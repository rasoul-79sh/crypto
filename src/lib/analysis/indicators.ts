import type { Candle } from "./types";

/**
 * Classic trend indicators, computed on closed candles only.
 * Every function returns a value per candle (NaN while it is still warming up),
 * so the caller can read "now" and "N candles ago" from the same series.
 */

/** Exponential moving average of closes. Seeded with the simple average of the first `period` closes. */
export function ema(values: number[], period: number): number[] {
  const out = new Array<number>(values.length).fill(Number.NaN);
  if (values.length < period) return out;
  const k = 2 / (period + 1);
  let prev = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
  out[period - 1] = prev;
  for (let i = period; i < values.length; i++) {
    prev = values[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

/** One more EMA step: the value the line would have if a candle closed at `price`. */
export function emaNext(prev: number, price: number, period: number): number {
  const k = 2 / (period + 1);
  return price * k + prev * (1 - k);
}

/** Wilder averages after the last closed candle — enough to continue the RSI in O(1). */
export interface RsiState {
  period: number;
  avgGain: number;
  avgLoss: number;
  /** Close of the last closed candle. */
  close: number;
}

/** NaN when price did not move at all (0/0): there is no meaningful RSI then. */
function rsiValue(avgGain: number, avgLoss: number): number {
  const total = avgGain + avgLoss;
  return total > 0 ? (100 * avgGain) / total : Number.NaN;
}

/**
 * Relative Strength Index with Wilder's smoothing.
 * First average = simple mean of the first `period` changes, afterwards
 * avg = (avg * (period - 1) + current) / period.
 * RSI = 100 - 100 / (1 + avgGain / avgLoss), written as 100 * gain / (gain + loss).
 */
export function rsi(closes: number[], period = 14): { values: number[]; state: RsiState | null } {
  const values = new Array<number>(closes.length).fill(Number.NaN);
  if (period < 1 || closes.length < period + 1) return { values, state: null };
  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i <= period; i++) {
    const d = closes[i] - closes[i - 1];
    if (d > 0) avgGain += d;
    else avgLoss -= d;
  }
  avgGain /= period;
  avgLoss /= period;
  values[period] = rsiValue(avgGain, avgLoss);
  for (let i = period + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    avgGain = (avgGain * (period - 1) + Math.max(d, 0)) / period;
    avgLoss = (avgLoss * (period - 1) + Math.max(-d, 0)) / period;
    values[i] = rsiValue(avgGain, avgLoss);
  }
  return { values, state: { period, avgGain, avgLoss, close: closes[closes.length - 1] } };
}

/** RSI including the forming candle, exactly as if it closed at `price`. */
export function rsiNext(state: RsiState, price: number): number {
  const d = price - state.close;
  const n = state.period;
  return rsiValue(
    (state.avgGain * (n - 1) + Math.max(d, 0)) / n,
    (state.avgLoss * (n - 1) + Math.max(-d, 0)) / n,
  );
}

/** Wilder's smoothing (used by ATR and ADX). */
function wilder(values: number[], period: number, start: number): number[] {
  const out = new Array<number>(values.length).fill(Number.NaN);
  if (values.length - start < period) return out;
  let sum = 0;
  for (let i = start; i < start + period; i++) sum += values[i];
  let prev = sum / period;
  out[start + period - 1] = prev;
  for (let i = start + period; i < values.length; i++) {
    prev = (prev * (period - 1) + values[i]) / period;
    out[i] = prev;
  }
  return out;
}

/** True range per candle (the first one is simply high - low). */
export function trueRanges(candles: Candle[]): number[] {
  return candles.map((c, i) => {
    if (i === 0) return c.high - c.low;
    const p = candles[i - 1].close;
    return Math.max(c.high - c.low, Math.abs(c.high - p), Math.abs(c.low - p));
  });
}

/** Average True Range (Wilder). */
export function atr(candles: Candle[], period = 14): number[] {
  return wilder(trueRanges(candles), period, 0);
}

export interface AdxPoint {
  adx: number;
  plusDi: number;
  minusDi: number;
  atr: number;
}

/**
 * Average Directional Index (Welles Wilder).
 * ADX measures how strong the trend is (not its side); +DI vs -DI gives the side.
 * Usual reading: below 20 = no real trend (range), 20–25 = trend forming, above 25 = trending.
 */
export function adx(candles: Candle[], period = 14): AdxPoint[] {
  const n = candles.length;
  const tr = new Array<number>(n).fill(0);
  const plusDm = new Array<number>(n).fill(0);
  const minusDm = new Array<number>(n).fill(0);
  for (let i = 1; i < n; i++) {
    const c = candles[i];
    const p = candles[i - 1];
    const up = c.high - p.high;
    const down = p.low - c.low;
    plusDm[i] = up > down && up > 0 ? up : 0;
    minusDm[i] = down > up && down > 0 ? down : 0;
    tr[i] = Math.max(c.high - c.low, Math.abs(c.high - p.close), Math.abs(c.low - p.close));
  }
  const smoothedTr = wilder(tr, period, 1);
  const sPlus = wilder(plusDm, period, 1);
  const sMinus = wilder(minusDm, period, 1);
  const dx = new Array<number>(n).fill(Number.NaN);
  const plusDi = new Array<number>(n).fill(Number.NaN);
  const minusDi = new Array<number>(n).fill(Number.NaN);
  let firstDx = -1;
  for (let i = 0; i < n; i++) {
    if (!(smoothedTr[i] > 0)) continue;
    plusDi[i] = (100 * sPlus[i]) / smoothedTr[i];
    minusDi[i] = (100 * sMinus[i]) / smoothedTr[i];
    const sum = plusDi[i] + minusDi[i];
    dx[i] = sum > 0 ? (100 * Math.abs(plusDi[i] - minusDi[i])) / sum : 0;
    if (firstDx < 0) firstDx = i;
  }
  const adxLine = firstDx < 0 ? new Array<number>(n).fill(Number.NaN) : wilder(dx.map((v) => (Number.isFinite(v) ? v : 0)), period, firstDx);
  return candles.map((_, i) => ({ adx: adxLine[i], plusDi: plusDi[i], minusDi: minusDi[i], atr: smoothedTr[i] }));
}

export interface Regression {
  /** Change of price per candle along the fitted line (in price units, at the line's last point). */
  slopePerCandle: number;
  /** Total move of the fitted line across the window, in percent. */
  movePercent: number;
  /** 0..1 — how straight the move is (1 = all closes on the line, 0 = no direction). */
  r2: number;
}

/**
 * Least-squares line through the log of the closes.
 * Using the log makes the result fair for coins of any price.
 */
export function linearRegression(closes: number[]): Regression | null {
  const n = closes.length;
  if (n < 10) return null;
  const ys = closes.map((c) => Math.log(c));
  const xMean = (n - 1) / 2;
  const yMean = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = i - xMean;
    const dy = ys[i] - yMean;
    sxy += dx * dy;
    sxx += dx * dx;
    syy += dy * dy;
  }
  if (sxx === 0) return null;
  const slope = sxy / sxx; // log units per candle
  const r2 = syy === 0 ? 0 : (sxy * sxy) / (sxx * syy);
  const lastFitted = Math.exp(yMean + slope * (n - 1 - xMean));
  return {
    slopePerCandle: lastFitted * slope,
    movePercent: (Math.exp(slope * (n - 1)) - 1) * 100,
    r2,
  };
}
