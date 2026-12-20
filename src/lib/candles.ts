import { TIMEFRAME_MS, type Candle, type Timeframe } from "./types";

/** A candle is closed once its full interval has elapsed. */
export function isCandleClosed(candle: Candle, timeframe: Timeframe, now = Date.now()): boolean {
  return candle.time + TIMEFRAME_MS[timeframe] <= now;
}

/** Splits a candle list into closed candles and the one still forming. */
export function splitCandles(
  candles: Candle[],
  timeframe: Timeframe,
  now = Date.now(),
): { closed: Candle[]; forming: Candle | null } {
  const sorted = [...candles].sort((a, b) => a.time - b.time);
  const last = sorted[sorted.length - 1];
  if (last && !isCandleClosed(last, timeframe, now)) {
    return { closed: sorted.slice(0, -1), forming: last };
  }
  return { closed: sorted, forming: null };
}

/** Milliseconds until the currently forming candle closes. */
export function msUntilNextClose(timeframe: Timeframe, now = Date.now()): number {
  const step = TIMEFRAME_MS[timeframe];
  return step - (now % step);
}
