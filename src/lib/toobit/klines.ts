import "server-only";
import { TtlCache } from "@/lib/cache";
import { isValidCandle, msUntilNextClose, splitCandles } from "@/lib/candles";
import { TIMEFRAME_MS, type Candle, type KlinesResponse, type MarketType, type Timeframe } from "@/lib/types";
import type { Priority } from "./rate-limiter";
import { toobitPublicGet } from "./rest";

/** Toobit kline row: [openTime, open, high, low, close, volume, closeTime, quoteVolume, trades, ...] */
type RawKline = [number, string, string, string, string, string, ...unknown[]];

type SplitKlines = Pick<KlinesResponse, "closed" | "forming" | "fetchedAt">;

const klineCache = new TtlCache<SplitKlines>(1_000);

export const DEFAULT_KLINE_LIMIT = 500;
/** The chart loads Toobit's maximum, so EMA 200 has ~800 candles to settle. */
export const CHART_KLINE_LIMIT = 1000;

function parseKline(row: RawKline, multiplier: number): Candle | null {
  const [t, o, h, l, c, v] = row;
  const candle: Candle = {
    time: Number(t),
    open: Number(o),
    high: Number(h),
    low: Number(l),
    close: Number(c),
    volume: Number(v) * multiplier,
  };
  return isValidCandle(candle) ? candle : null;
}

/** True when the newest candle that should be closed by now is missing. */
export function isBehind(lastClosedTime: number, timeframe: Timeframe, now = Date.now()): boolean {
  return lastClosedTime + 2 * TIMEFRAME_MS[timeframe] <= now;
}

/**
 * Fetches candles for one symbol. The same `/quote/v1/klines` endpoint serves
 * spot (`BTCUSDT`) and futures (`BTC-SWAP-USDT`); the symbol id keeps the two
 * markets apart, and the cache key includes the market as well.
 *
 * Results are cached until the current candle closes (capped by `maxAgeMs`,
 * 0 = share only concurrent requests). Closed and forming candles are separated
 * at fetch time: a cached half-finished candle must never be taken for a closed one.
 */
export async function getKlines(
  market: MarketType,
  symbol: string,
  timeframe: Timeframe,
  options: { limit?: number; multiplier?: number; maxAgeMs?: number; priority?: Priority; /** Older history: candles up to this time. */ endTime?: number } = {},
): Promise<KlinesResponse> {
  const limit = Math.min(Math.max(options.limit ?? DEFAULT_KLINE_LIMIT, 50), 1000);
  const multiplier = options.multiplier ?? 1;
  const key = `${market}:${symbol}:${timeframe}:${limit}${options.endTime ? `:${options.endTime}` : ""}`;

  const split = await klineCache.getOrLoad(key, async () => {
    const now = Date.now();
    const rows = await toobitPublicGet<RawKline[]>("/quote/v1/klines", {
      symbol,
      interval: timeframe,
      limit,
      endTime: options.endTime ?? now,
    }, options.priority ?? "high");
    if (!Array.isArray(rows)) throw new Error("Unexpected kline payload");
    const parsed = rows
      .map((r) => parseKline(r, multiplier))
      .filter((c): c is Candle => c !== null);
    const { closed, forming } = splitCandles(parsed, timeframe, now);
    const last = closed[closed.length - 1];
    let ttl = Math.min(msUntilNextClose(timeframe, now), options.maxAgeMs ?? 60_000);
    if (last && isBehind(last.time, timeframe, now)) ttl = Math.min(ttl, 5_000); // the new candle is not published yet
    return { value: { closed, forming, fetchedAt: now }, ttlMs: ttl };
  });

  return { market, symbol, timeframe, ...split };
}
