import "server-only";
import { TtlCache } from "@/lib/cache";
import { InsufficientDataError } from "@/lib/analysis";
import { HIGHER_TIMEFRAMES } from "@/lib/analysis/pivots";
import { msUntilNextClose } from "@/lib/candles";
import { backtest, estimate, type BacktestStats } from "@/lib/signal/backtest";
import { evaluate, TARGET_R, timeMachine, TREND_TF, type History } from "@/lib/signal/engine";
import type { SpotSignal, Verdict } from "@/lib/signal/types";
import type { Candle, Timeframe } from "@/lib/types";
import { CHART_KLINE_LIMIT, getKlines, isBehind } from "./klines";
import type { Priority } from "./rate-limiter";

const BTC = "BTCUSDT";
/** Large, long-listed coins: the wider evidence behind the chance shown for one coin. */
const POOL = [BTC, "ETHUSDT", "SOLUSDT", "XRPUSDT", "BNBUSDT", "DOGEUSDT", "ADAUSDT", "LINKUSDT"];
const POOL_TTL = 12 * 60 * 60_000;

const signals = new TtlCache<Omit<SpotSignal, "pool" | "estimate" | "verdict">>(300);
const pools = new TtlCache<BacktestStats>(8);

/** Lets other requests run between slices of a backtest. */
const pause = () => new Promise<void>((r) => setImmediate(r));

const candlesOf = async (symbol: string, tf: Timeframe, priority: Priority): Promise<Candle[]> =>
  (await getKlines("spot", symbol, tf, { limit: CHART_KLINE_LIMIT, priority, maxAgeMs: 10_000 })).closed;

async function loadHistory(symbol: string, tf: Timeframe, priority: Priority): Promise<History> {
  const big = TREND_TF[tf] === "1w" ? "1d" : (TREND_TF[tf] as Timeframe);
  const higher = HIGHER_TIMEFRAMES[tf];
  const [closed, btc, ...lists] = await Promise.all([
    candlesOf(symbol, tf, priority),
    symbol === BTC ? null : candlesOf(BTC, big, priority),
    ...higher.map((h) => candlesOf(symbol, h, priority)),
  ]);
  return { timeframe: tf, closed, btc, downloaded: Object.fromEntries(higher.map((h, i) => [h, lists[i]])) };
}

const loadPool = (tf: Timeframe) =>
  pools.getOrLoad(tf, async () => {
    const sum: BacktestStats = { trades: 0, wins: 0, sumR: 0, medianHold: null };
    const holds: number[] = [];
    let loaded = 0;
    for (const symbol of POOL) {
      try {
        const s = await backtest(await loadHistory(symbol, tf, "normal"), pause);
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
    return { value: sum, ttlMs: loaded >= 5 ? POOL_TTL : 60_000 };
  });

export async function getSpotSignal(symbol: string, tf: Timeframe): Promise<SpotSignal> {
  const base = await signals.getOrLoad(`${symbol}:${tf}`, async () => {
    const h = await loadHistory(symbol, tf, "high");
    if (h.closed.length < 60) throw new InsufficientDataError(h.closed.length, 60);
    const last = h.closed[h.closed.length - 1];
    const now = evaluate(timeMachine(h).at(h.closed.length - 1));
    const stats = await backtest(h, pause);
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
