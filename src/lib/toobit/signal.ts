import "server-only";
import { TtlCache } from "@/lib/cache";
import { InsufficientDataError } from "@/lib/analysis";
import { HIGHER_TIMEFRAMES } from "@/lib/analysis/pivots";
import { msUntilNextClose } from "@/lib/candles";
import { backtest, estimate, type BacktestStats } from "@/lib/signal/backtest";
import { evaluate, TARGET_R, timeMachine, TREND_TF, type History } from "@/lib/signal/engine";
import type { SignalSummary, SpotSignal, Verdict } from "@/lib/signal/types";
import type { Candle, Timeframe } from "@/lib/types";
import { CHART_KLINE_LIMIT, getKlines, isBehind } from "./klines";
import type { Priority } from "./rate-limiter";

const BTC = "BTCUSDT";
/** Large, long-listed coins: the wider evidence behind the chance shown for one coin. */
const POOL = [BTC, "ETHUSDT", "SOLUSDT", "XRPUSDT", "BNBUSDT", "DOGEUSDT", "ADAUSDT", "LINKUSDT"];
/** One more candle hardly changes a record of 1000 candles, so the replay is kept for half a day. */
const STATS_TTL = 12 * 60 * 60_000;

const signals = new TtlCache<Omit<SpotSignal, "pool" | "estimate" | "verdict">>(3_000);
const records = new TtlCache<BacktestStats>(3_000);
const pools = new TtlCache<BacktestStats>(8);

/** Lets other requests run between slices of a backtest. */
const pause = () => new Promise<void>((r) => setImmediate(r));

const candlesOf = async (symbol: string, tf: Timeframe, priority: Priority, maxAgeMs = 10_000): Promise<Candle[]> =>
  (await getKlines("spot", symbol, tf, { limit: CHART_KLINE_LIMIT, priority, maxAgeMs })).closed;

async function loadHistory(symbol: string, tf: Timeframe, priority: Priority): Promise<History> {
  const big = TREND_TF[tf] === "1w" ? "1d" : (TREND_TF[tf] as Timeframe);
  const higher = HIGHER_TIMEFRAMES[tf];
  // Bulk work does not keep the candles of 500 coins in memory.
  const age = priority === "high" ? 10_000 : 0;
  const [closed, btc, ...lists] = await Promise.all([
    candlesOf(symbol, tf, priority, age),
    symbol === BTC ? null : candlesOf(BTC, big, priority),
    ...higher.map((h) => candlesOf(symbol, h, priority, age)),
  ]);
  return { timeframe: tf, closed, btc, downloaded: Object.fromEntries(higher.map((h, i) => [h, lists[i]])) };
}

/** Track record of the rule on one coin. */
const recordOf = (symbol: string, tf: Timeframe, h: History) =>
  records.getOrLoad(`${symbol}:${tf}`, async () => ({ value: await backtest(h, pause), ttlMs: STATS_TTL }));

const loadPool = (tf: Timeframe) =>
  pools.getOrLoad(tf, async () => {
    const sum: BacktestStats = { trades: 0, wins: 0, sumR: 0, medianHold: null };
    const holds: number[] = [];
    let loaded = 0;
    for (const symbol of POOL) {
      try {
        const s = records.get(`${symbol}:${tf}`) ?? (await recordOf(symbol, tf, await loadHistory(symbol, tf, "normal")));
        loaded++;
        sum.trades += s.trades;
        sum.wins += s.wins;
        sum.sumR += s.sumR;
        if (s.medianHold !== null) holds.push(s.medianHold);
      } catch {
        // Not listed or not reachable: the others still count.
      }
    }
    holds.sort((a, b) => a - b);
    if (holds.length) sum.medianHold = holds[Math.floor(holds.length / 2)];
    // With most coins missing the pool is not representative: use it briefly, then try again.
    return { value: sum, ttlMs: loaded >= 5 ? STATS_TTL : 60_000 };
  });

export async function getSpotSignal(symbol: string, tf: Timeframe, priority: Priority = "high"): Promise<SpotSignal> {
  const base = await signals.getOrLoad(`${symbol}:${tf}`, async () => {
    const h = await loadHistory(symbol, tf, priority);
    if (h.closed.length < 60) throw new InsufficientDataError(h.closed.length, 60);
    const last = h.closed[h.closed.length - 1];
    const now = evaluate(timeMachine(h).at(h.closed.length - 1));
    const stats = await recordOf(symbol, tf, h);
    const ttlMs = isBehind(last.time, tf) ? Math.min(20_000, msUntilNextClose(tf)) : msUntilNextClose(tf);
    return { value: { ...now, symbol, timeframe: tf, basedOnCandleTime: last.time, stats }, ttlMs };
  });

  const pool = pools.get(tf) ?? null;
  if (!pool) void loadPool(tf).catch(() => {}); // the first answer does not wait for it; the page asks again

  // Without a concrete plan the chance is shown for the rule's standard target of 2 × risk.
  const standard = { ...base.anyPlan, target: base.anyPlan.entry + TARGET_R * (base.anyPlan.entry - base.anyPlan.stop) };
  const est = estimate(base.stats, pool, base.plan ?? base.conditions[0]?.plan ?? standard);
  const against = [base.trend, base.higherTrend, base.btcTrend].includes("down");
  const verdict: Verdict = against ? "avoid" : base.plan && pool && est.expectedR > 0 && est.chance > est.breakEven ? "buy" : "wait";
  return { ...base, pool, estimate: est, verdict };
}

/** Coins of the list are worked through one at a time, so an opened coin page is not slowed down much. */
let queue: Promise<unknown> = Promise.resolve();

async function summarize(symbol: string, tf: Timeframe): Promise<SignalSummary> {
  try {
    const s = await getSpotSignal(symbol, tf, "low");
    const waits = s.conditions.map((c) => c.trigger).sort((a, b) => Math.abs(a - s.lastClose) - Math.abs(b - s.lastClose));
    return {
      symbol,
      ok: true,
      verdict: s.verdict,
      chance: s.estimate.chance,
      plan: s.plan && { stop: s.plan.stop, target: s.plan.target },
      waitFor: waits[0] ?? null,
    };
  } catch (err) {
    const few = err instanceof InsufficientDataError;
    return { symbol, ok: false, error: few ? "سابقه این ارز برای تحلیل کافی نیست." : (err as Error).message, retryable: !few };
  }
}

/** Same numbers as the coin page. Waits for the record of the large coins, so nothing shown changes a moment later. */
export async function getSignalSummaries(symbols: string[], tf: Timeframe): Promise<SignalSummary[]> {
  if (!pools.get(tf)) await loadPool(tf);
  const out: SignalSummary[] = [];
  for (const symbol of symbols) {
    const mine = queue.then(() => summarize(symbol, tf));
    queue = mine;
    out.push(await mine);
  }
  return out;
}
