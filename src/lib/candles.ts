import { TIMEFRAME_MS, type Candle, type Timeframe } from "./types";

/** Rejects rows that cannot be a real candle, so they never reach an indicator. */
export function isValidCandle(c: Candle): boolean {
  return (
    [c.time, c.open, c.high, c.low, c.close].every((x) => Number.isFinite(x) && x > 0) &&
    Number.isFinite(c.volume) &&
    c.volume >= 0 &&
    c.high >= c.low
  );
}

/**
 * Why an RSI on these closed candles would be misleading, or null when they are fine.
 * Checks the stretch that dominates the value: enough history, no large holes, not outdated.
 */
export function rsiDataProblem(closed: Candle[], timeframe: Timeframe, period: number, now = Date.now()): string | null {
  const need = period * 3;
  if (closed.length < need) return `تعداد کندل کافی نیست (${closed.length} از ${need}).`;
  const step = TIMEFRAME_MS[timeframe];
  const recent = closed.slice(-need);
  const last = recent[recent.length - 1];
  const expected = (last.time - recent[0].time) / step + 1;
  if (expected > need * 1.1) return "بین کندل‌های اخیر جای خالی وجود دارد.";
  if (now - (last.time + step) > 3 * step) return "کندل تازه‌ای از Toobit نرسیده است.";
  return null;
}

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
  const sorted = [...candles].sort((a, b) => a.time - b.time).filter((c, i, arr) => c.time !== arr[i + 1]?.time);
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
