import "server-only";
import { TtlCache } from "@/lib/cache";
import { msUntilNextClose, splitCandles } from "@/lib/candles";
import type { Candle, KlinesResponse, MarketType, Timeframe } from "@/lib/types";
import { toobitPublicGet } from "./rest";

/** Toobit kline row: [openTime, open, high, low, close, volume, closeTime, quoteVolume, trades, ...] */
type RawKline = [number, string, string, string, string, string, ...unknown[]];

const klineCache = new TtlCache<Candle[]>(6_000);

export const DEFAULT_KLINE_LIMIT = 500;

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
  const valid = [candle.time, candle.open, candle.high, candle.low, candle.close].every(
    (x) => Number.isFinite(x) && x > 0,
  );
  return valid ? candle : null;
}

/**
 * Fetches candles for one symbol. The same `/quote/v1/klines` endpoint serves
 * spot (`BTCUSDT`) and futures (`BTC-SWAP-USDT`); the symbol id keeps the two
 * markets apart, and the cache key includes the market as well.
 *
 * Results are cached until shortly after the current candle closes (capped),
 * because closed candles never change.
 */
export async function getKlines(
  market: MarketType,
  symbol: string,
  timeframe: Timeframe,
  options: { limit?: number; multiplier?: number; maxAgeMs?: number; priority?: "high" | "low" } = {},
): Promise<KlinesResponse> {
  const limit = Math.min(Math.max(options.limit ?? DEFAULT_KLINE_LIMIT, 50), 1000);
  const multiplier = options.multiplier ?? 1;
  const key = `${market}:${symbol}:${timeframe}:${limit}`;

  const candles = await klineCache.getOrLoad(key, async () => {
    const now = Date.now();
    const rows = await toobitPublicGet<RawKline[]>("/quote/v1/klines", {
      symbol,
      interval: timeframe,
      limit,
      endTime: now,
    }, options.priority ?? "high");
    if (!Array.isArray(rows)) throw new Error("Unexpected kline payload");
    const parsed = rows
      .map((r) => parseKline(r, multiplier))
      .filter((c): c is Candle => c !== null);
    const untilClose = msUntilNextClose(timeframe, now) + 1_500;
    const ttl = Math.min(untilClose, options.maxAgeMs ?? 60_000);
    return { value: parsed, ttlMs: ttl };
  });

  const { closed, forming } = splitCandles(candles, timeframe);
  return { market, symbol, timeframe, closed, forming, fetchedAt: Date.now() };
}
