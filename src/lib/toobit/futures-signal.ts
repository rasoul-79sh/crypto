import "server-only";
import { InsufficientDataError } from "@/lib/analysis";
import { TtlCache } from "@/lib/cache";
import { msUntilNextClose } from "@/lib/candles";
import { bigTrends, runMtf } from "@/lib/futures/mtf";
import { runPatterns, WARMUP } from "@/lib/futures/patterns";
import { addRecords } from "@/lib/futures/trade";
import type { FuturesResult, StrategyId, TradeRecord } from "@/lib/futures/types";
import type { Candle, Timeframe } from "@/lib/types";
import { getKlines, isBehind } from "./klines";
import type { Priority } from "./rate-limiter";

/** Large coins whose combined record is shown as the track record of a strategy. */
const POOL = ["BTC", "ETH", "SOL", "XRP", "BNB", "DOGE", "ADA", "LINK"].map((c) => `${c}-SWAP-USDT`);
const POOL_TTL = 12 * 60 * 60_000;

const results = new TtlCache<FuturesResult>(3_000);
/** Daily and 4h candles change rarely; keeping them saves most downloads of strategy 2. */
const bigCandles = new TtlCache<Candle[]>(1_200);
const pools = new TtlCache<Record<string, TradeRecord>>(8);

/** Lets other requests run between slices of the calculation. */
const pause = () => new Promise<void>((r) => setImmediate(r));

const ttlOf = (candles: Candle[], tf: Timeframe) => {
  const last = candles[candles.length - 1];
  const next = msUntilNextClose(tf);
  return last && isBehind(last.time, tf) ? Math.min(20_000, next) : next;
};

const download = async (symbol: string, tf: Timeframe, limit: number, priority: Priority) =>
  (await getKlines("futures", symbol, tf, { limit, priority, maxAgeMs: 0 })).closed;

const bigOf = (symbol: string, tf: "4h" | "1d", limit: number, priority: Priority) =>
  bigCandles.getOrLoad(`${symbol}:${tf}`, async () => {
    const value = await download(symbol, tf, limit, priority);
    return { value, ttlMs: ttlOf(value, tf) };
  });

async function loadPatterns(symbol: string, tf: Timeframe, priority: Priority): Promise<{ value: FuturesResult; ttlMs: number }> {
  const closed = await download(symbol, tf, 1000, priority);
  if (closed.length < WARMUP) throw new InsufficientDataError(closed.length, WARMUP);
  const rules = await runPatterns(closed, tf, pause);
  return { value: { symbol, ok: true, strategy: "patterns", timeframe: tf, lastClose: closed[closed.length - 1].close, rules }, ttlMs: ttlOf(closed, tf) };
}

async function loadMtf(symbol: string, priority: Priority, always = false): Promise<{ value: FuturesResult; ttlMs: number }> {
  const [d1, h4] = await Promise.all([bigOf(symbol, "1d", 400, priority), bigOf(symbol, "4h", 700, priority)]);
  if (h4.length === 0) throw new InsufficientDataError(0, 60);
  const big = bigTrends({ d1, h4 });
  const now = Date.now();
  // Without agreement there can be no entry, so the small timeframes are not even downloaded.
  if (!always && !big.at(now).aligned) {
    const { view, rule } = await runMtf({ d1, h4 }, now, big, pause);
    return { value: { symbol, ok: true, strategy: "mtf", lastClose: h4[h4.length - 1].close, view, rule }, ttlMs: Math.min(ttlOf(h4, "4h"), ttlOf(d1, "1d")) };
  }
  const [h1, m15] = await Promise.all([download(symbol, "1h", 1000, priority), download(symbol, "15m", 1000, priority)]);
  const { view, rule } = await runMtf({ d1, h4, h1, m15 }, now, big, pause);
  const last = (m15.length ? m15 : h4).at(-1)!;
  return { value: { symbol, ok: true, strategy: "mtf", lastClose: last.close, view, rule }, ttlMs: Math.min(ttlOf(m15, "15m"), ttlOf(h1, "1h")) };
}

const load = (symbol: string, strategy: StrategyId, tf: Timeframe, priority: Priority) =>
  results.getOrLoad(keyOf(symbol, strategy, tf), () => (strategy === "patterns" ? loadPatterns(symbol, tf, priority) : loadMtf(symbol, priority)));

const scopeOf = (strategy: StrategyId, tf: Timeframe) => (strategy === "patterns" ? `patterns:${tf}` : "mtf");
const keyOf = (symbol: string, strategy: StrategyId, tf: Timeframe) => `${symbol}:${scopeOf(strategy, tf)}`;

const loadPool = (strategy: StrategyId, tf: Timeframe) =>
  pools.getOrLoad(scopeOf(strategy, tf), async () => {
    const sum: Record<string, TradeRecord> = {};
    let loaded = 0;
    for (const symbol of POOL) {
      try {
        const { value } = strategy === "patterns" ? await loadPatterns(symbol, tf, "normal") : await loadMtf(symbol, "normal", true);
        if (!value.ok) continue;
        const records = value.strategy === "patterns" ? Object.entries(value.rules).map(([id, r]) => [id, r.record] as const) : [["mtf", value.rule.record] as const];
        for (const [id, r] of records) sum[id] = sum[id] ? addRecords(sum[id], r) : r;
        loaded++;
      } catch {
        // Not listed or not reachable: the others still count.
      }
    }
    return { value: sum, ttlMs: loaded >= 5 ? POOL_TTL : 60_000 };
  });

/** Ready record, or null while it is computed in the background; the page asks again. */
export function getFuturesPool(strategy: StrategyId, tf: Timeframe): Record<string, TradeRecord> | null {
  const ready = pools.get(scopeOf(strategy, tf));
  if (!ready) void loadPool(strategy, tf).catch(() => {});
  return ready ?? null;
}

export async function getFuturesSignals(symbols: string[], strategy: StrategyId, tf: Timeframe, priority: Priority): Promise<FuturesResult[]> {
  return Promise.all(
    symbols.map(async (symbol): Promise<FuturesResult> => {
      try {
        return await load(symbol, strategy, tf, priority);
      } catch (err) {
        const few = err instanceof InsufficientDataError;
        return { symbol, ok: false, error: few ? "سابقه این ارز برای تحلیل کافی نیست." : (err as Error).message, retryable: !few };
      }
    }),
  );
}
