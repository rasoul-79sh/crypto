import { atr, rsi } from "./indicators";
import type { Candle } from "./types";

export type ReversalPattern = "pin" | "engulfing" | "star";
export type ReversalDirection = "up" | "down";
/**
 * worked  = price then moved TARGET_ATR away in the new direction: this candle did start a reversal
 * failed  = a candle closed beyond the pattern's extreme first
 * pending = neither yet, still inside the waiting time
 * expired = neither happened within MAX_WAIT candles
 */
export type ReversalStatus = "worked" | "failed" | "pending" | "expired";

export interface ReversalSignal {
  /** Index of the last candle of the pattern (the one whose close completes it). */
  index: number;
  time: number;
  /** Open time of the first candle of the pattern (same as `time` for a pin bar). */
  startTime: number;
  pattern: ReversalPattern;
  direction: ReversalDirection;
  low: number;
  high: number;
  close: number;
  status: ReversalStatus;
  /** Extra evidence known at the close of the pattern. */
  highVolume: boolean;
  /** RSI was below 30 (bullish) or above 70 (bearish) around the pattern. */
  rsiExtreme: boolean;
}

/** The pattern must be the extreme of this many candles, and the move into it is measured over them. */
const LOOKBACK = 10;
/** Size of the move that must come before the pattern, in ATRs. */
const MIN_PRIOR_MOVE = 2;
/** Move away from the pattern's close that counts as a real reversal, in ATRs. */
export const TARGET_ATR = 2;
export const MAX_WAIT = 20;

export const PATTERN_LABEL: Record<ReversalPattern, Record<ReversalDirection, string>> = {
  pin: { up: "پین‌بار صعودی", down: "پین‌بار نزولی" },
  engulfing: { up: "اینگالفینگ صعودی", down: "اینگالفینگ نزولی" },
  star: { up: "ستاره صبحگاهی", down: "ستاره عصرگاهی" },
};
export const PATTERN_SHORT: Record<ReversalPattern, string> = { pin: "پین‌بار", engulfing: "اینگالفینگ", star: "ستاره" };

const body = (c: Candle) => Math.abs(c.close - c.open);
const range = (c: Candle) => c.high - c.low;

/** Turns prices upside down, so one set of bullish rules serves both directions. */
const mirror = (c: Candle): Candle => ({ ...c, open: -c.open, close: -c.close, high: -c.low, low: -c.high });

/** Long lower wick, small body near the top. */
function isPin(c: Candle, unit: number): boolean {
  const r = range(c);
  if (r < 0.8 * unit) return false;
  const lower = Math.min(c.open, c.close) - c.low;
  const upper = c.high - Math.max(c.open, c.close);
  return lower >= 0.6 * r && body(c) <= 0.35 * r && upper <= 0.2 * r;
}

/** A green body that covers the whole body of the red candle before it. */
function isEngulfing(p: Candle, c: Candle, unit: number): boolean {
  return (
    p.close < p.open &&
    c.close > c.open &&
    c.open <= p.close &&
    c.close > p.open &&
    body(p) >= 0.15 * unit &&
    body(c) >= 0.6 * unit &&
    body(c) >= 0.5 * range(c)
  );
}

/** Big red, small pause, then a green candle closing above the middle of the red one. */
function isStar(a: Candle, b: Candle, c: Candle, unit: number): boolean {
  return (
    a.close < a.open &&
    body(a) >= 0.7 * unit &&
    body(b) <= 0.35 * body(a) &&
    Math.max(b.open, b.close) <= a.close + 0.25 * body(a) &&
    c.close > c.open &&
    body(c) >= 0.5 * unit &&
    c.close >= (a.open + a.close) / 2
  );
}

function outcome(cs: Candle[], i: number, low: number, unit: number): ReversalStatus {
  const target = cs[i].close + TARGET_ATR * unit;
  const end = Math.min(cs.length - 1, i + MAX_WAIT);
  for (let k = i + 1; k <= end; k++) {
    if (cs[k].close < low) return "failed";
    if (cs[k].high >= target) return "worked";
  }
  return i + MAX_WAIT > cs.length - 1 ? "pending" : "expired";
}

/**
 * Candles that turn the market around: pin bar, engulfing and morning / evening star.
 *
 * A shape alone is not enough: it must appear at the end of a real move (at least
 * MIN_PRIOR_MOVE ATRs) and be the lowest low (highest high) of the last LOOKBACK candles.
 * Finding a pattern uses only candles up to its own close; what happened afterwards is
 * reported separately in `status`. Closed candles only, oldest first.
 */
export function detectReversals(closed: Candle[]): ReversalSignal[] {
  const unitAt = atr(closed, 14);
  const rsiAt = rsi(closed.map((c) => c.close), 14).values;
  const out: ReversalSignal[] = [];

  for (const direction of ["up", "down"] as const) {
    const cs = direction === "up" ? closed : closed.map(mirror);
    let lastIndex = -10;
    for (let i = LOOKBACK + 3; i < cs.length; i++) {
      const unit = unitAt[i - 1]; // volatility before the pattern candle, so a huge candle does not hide itself
      if (!(unit > 0)) continue;

      let pattern: ReversalPattern | null = null;
      let size = 1;
      if (isStar(cs[i - 2], cs[i - 1], cs[i], unit)) [pattern, size] = ["star", 3];
      else if (isEngulfing(cs[i - 1], cs[i], unit)) [pattern, size] = ["engulfing", 2];
      else if (isPin(cs[i], unit)) pattern = "pin";
      if (!pattern) continue;

      const first = i - size + 1;
      const group = cs.slice(first, i + 1);
      const before = cs.slice(first - LOOKBACK, first);
      const low = Math.min(...group.map((c) => c.low));
      if (low > Math.min(...before.map((c) => c.low))) continue;
      if (Math.max(...before.map((c) => c.high)) - low < MIN_PRIOR_MOVE * unit) continue;

      const volumes = closed.slice(Math.max(0, i - 20), i).map((c) => c.volume);
      const avgVolume = volumes.reduce((a, b) => a + b, 0) / volumes.length;
      const rsis = rsiAt.slice(first - 1, i + 1);
      const real = closed.slice(first, i + 1);
      const signal: ReversalSignal = {
        index: i,
        time: closed[i].time,
        startTime: closed[first].time,
        pattern,
        direction,
        low: Math.min(...real.map((c) => c.low)),
        high: Math.max(...real.map((c) => c.high)),
        close: closed[i].close,
        status: outcome(cs, i, low, unit),
        highVolume: avgVolume > 0 && closed[i].volume >= 1.3 * avgVolume,
        rsiExtreme: rsis.some((v) => (direction === "up" ? v <= 30 : v >= 70)),
      };
      // One turning point often makes two shapes in a row (a pin bar, then an engulfing): keep the newer one.
      if (first <= lastIndex + 1) out.pop();
      out.push(signal);
      lastIndex = i;
    }
  }
  return out.sort((a, b) => a.index - b.index);
}

/** How many candles ago a fresh bullish pattern may be to be flagged in the coin list. */
export const FRESH_CANDLES = 3;

/** Newest bullish pattern of the last FRESH_CANDLES closed candles that has not failed. */
export function freshBullish(closed: Candle[]): (Pick<ReversalSignal, "pattern" | "time" | "status">) | null {
  // Enough history for ATR / RSI to settle, without scanning all of it for every coin.
  const recent = closed.slice(-120);
  const hit = detectReversals(recent).findLast(
    (s) => s.direction === "up" && s.status !== "failed" && s.index >= recent.length - FRESH_CANDLES,
  );
  return hit ? { pattern: hit.pattern, time: hit.time, status: hit.status } : null;
}
