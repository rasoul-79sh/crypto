import type { Candle, SwingPoint } from "./types";

/**
 * Average high-low range of the last `period` candles. Used only as a
 * volatility yardstick for tolerances (so thresholds scale with each coin and
 * timeframe); it is not used as a trading signal.
 */
export function averageRange(candles: Candle[], period = 100): number {
  const slice = candles.slice(-period);
  if (slice.length === 0) return 0;
  const sum = slice.reduce((acc, c) => acc + (c.high - c.low), 0);
  return sum / slice.length;
}

/**
 * Fractal swing points: a swing high is a candle whose high is strictly above
 * the `depth` candles before it and not exceeded by the `depth` candles after
 * it (mirror for swing lows). The last `depth` candles can never be confirmed,
 * which is what we want — only settled structure is used.
 */
export function findFractalSwings(candles: Candle[], depth: number): SwingPoint[] {
  const out: SwingPoint[] = [];
  for (let i = depth; i < candles.length - depth; i++) {
    const c = candles[i];
    let isHigh = true;
    let isLow = true;
    for (let k = 1; k <= depth && (isHigh || isLow); k++) {
      const left = candles[i - k];
      const right = candles[i + k];
      if (!(c.high > left.high && c.high >= right.high)) isHigh = false;
      if (!(c.low < left.low && c.low <= right.low)) isLow = false;
    }
    if (isHigh) out.push({ index: i, time: c.time, price: c.high, type: "high" });
    if (isLow) out.push({ index: i, time: c.time, price: c.low, type: "low" });
  }
  return out;
}

/**
 * ZigZag market structure. A pivot is only confirmed after price reverses
 * from the running extreme by at least `threshold` (absolute price), so a
 * single candle or minor noise cannot create a swing. Pivots strictly
 * alternate high / low and each is the true extreme of its leg.
 *
 * The final, still-running extreme is NOT returned because it is unconfirmed.
 */
export function zigzagPivots(candles: Candle[], threshold: number): SwingPoint[] {
  if (candles.length < 2 || !(threshold > 0)) return [];
  const pivots: SwingPoint[] = [];
  type Ext = { index: number; price: number };
  let hi: Ext = { index: 0, price: candles[0].high };
  let lo: Ext = { index: 0, price: candles[0].low };
  let state: "up" | "down" | null = null;

  const push = (e: Ext, type: "high" | "low") =>
    pivots.push({ index: e.index, time: candles[e.index].time, price: e.price, type });

  for (let i = 1; i < candles.length; i++) {
    const c = candles[i];
    if (state === null) {
      if (c.high > hi.price) hi = { index: i, price: c.high };
      if (c.low < lo.price) lo = { index: i, price: c.low };
      if (hi.price - lo.price >= threshold) {
        if (hi.index > lo.index) {
          push(lo, "low");
          state = "up";
        } else {
          push(hi, "high");
          state = "down";
        }
      }
    } else if (state === "up") {
      if (c.high >= hi.price) {
        hi = { index: i, price: c.high };
      } else if (hi.price - c.low >= threshold) {
        push(hi, "high");
        state = "down";
        lo = { index: i, price: c.low };
      }
    } else {
      if (c.low <= lo.price) {
        lo = { index: i, price: c.low };
      } else if (c.high - lo.price >= threshold) {
        push(lo, "low");
        state = "up";
        hi = { index: i, price: c.high };
      }
    }
  }
  return pivots;
}
