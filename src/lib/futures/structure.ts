import { atr } from "@/lib/analysis/indicators";
import type { TrendDirection } from "@/lib/analysis/types";
import type { Candle } from "@/lib/types";

export interface Pivot {
  type: "high" | "low";
  index: number;
  price: number;
  /** Candle whose close confirmed the pivot. Nothing may use it earlier. */
  confirmedAt: number;
  /** First candle that CLOSED beyond it. */
  brokenAt: number | null;
}

/** A close beyond the last confirmed swing. */
export interface Break {
  /** CHoCH = against the structure so far, BOS = with it. */
  kind: "CHoCH" | "BOS";
  dir: 1 | -1;
  index: number;
  pivot: Pivot;
}

export interface Structure {
  atr: number[];
  pivots: Pivot[];
  breaks: Break[];
  /** Break that happened on candle i, if any. */
  breakAt: (Break | undefined)[];
  /** How many entries of `pivots` were confirmed when candle i closed. */
  known: number[];
}

/**
 * Market structure in one forward pass. What is said about candle i depends on candles
 * 0..i only, so adding candles never changes an earlier answer (no repainting).
 * A swing is confirmed once price has turned back by `multiple` ATRs.
 */
export function readStructure(candles: Candle[], multiple: number): Structure {
  const raw = atr(candles, 14);
  const out: Structure = { atr: [], pivots: [], breaks: [], breakAt: new Array(candles.length), known: [] };
  if (candles.length === 0) return out;
  let sum = 0;
  let hi = 0;
  let lo = 0;
  let leg: 1 | -1 | 0 = 0;
  let lastHigh: Pivot | null = null;
  let lastLow: Pivot | null = null;
  let bias: 1 | -1 | 0 = 0;

  const confirm = (type: Pivot["type"], index: number, at: number) => {
    const p: Pivot = { type, index, price: type === "high" ? candles[index].high : candles[index].low, confirmedAt: at, brokenAt: null };
    out.pivots.push(p);
    if (type === "high") lastHigh = p;
    else lastLow = p;
  };
  const broke = (pivot: Pivot, dir: 1 | -1, index: number) => {
    pivot.brokenAt = index;
    const b: Break = { kind: bias === -dir ? "CHoCH" : "BOS", dir, index, pivot };
    bias = dir;
    out.breaks.push(b);
    out.breakAt[index] = b;
  };

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    sum += c.high - c.low;
    const unit = raw[i] > 0 ? raw[i] : sum / (i + 1);
    out.atr.push(unit);

    const h = lastHigh as Pivot | null;
    const l = lastLow as Pivot | null;
    if (h && h.brokenAt === null && c.close > h.price) broke(h, 1, i);
    else if (l && l.brokenAt === null && c.close < l.price) broke(l, -1, i);

    const turn = unit * multiple;
    if (leg >= 0 && c.high >= candles[hi].high) hi = i;
    else if (leg === 1 && candles[hi].high - c.low >= turn) {
      confirm("high", hi, i);
      leg = -1;
      lo = i;
      out.known.push(out.pivots.length);
      continue;
    }
    if (leg <= 0 && c.low <= candles[lo].low) lo = i;
    else if (leg === -1 && c.high - candles[lo].low >= turn) {
      confirm("low", lo, i);
      leg = 1;
      hi = i;
    }
    if (leg === 0 && hi !== lo && candles[hi].high - candles[lo].low >= turn) {
      if (hi > lo) confirm("low", lo, i);
      else confirm("high", hi, i);
      leg = hi > lo ? 1 : -1;
    }
    out.known.push(out.pivots.length);
  }
  return out;
}

export interface TrendReading {
  direction: TrendDirection;
  why: string;
}

/**
 * HH + HL = up, LH + LL = down, anything else = sideways, as known when candle i closed.
 * A close beyond the last swing counts as the new high / low, so a broken structure
 * stops being a trend at once.
 */
export function trendAt(s: Structure, i: number): TrendReading | null {
  const seen = s.pivots.slice(0, s.known[i] ?? 0);
  const highs = seen.filter((p) => p.type === "high").slice(-2);
  const lows = seen.filter((p) => p.type === "low").slice(-2);
  if (highs.length < 2 || lows.length < 2) return null;
  const tol = 0.25 * s.atr[i];
  const broken = (p: Pivot) => p.brokenAt !== null && p.brokenAt <= i;
  const dir = ([a, b]: Pivot[]) => (b.price > a.price + tol ? 1 : b.price < a.price - tol ? -1 : 0);
  const upBreak = broken(highs[1]);
  const downBreak = broken(lows[1]);
  const h = upBreak ? 1 : dir(highs);
  const l = downBreak ? -1 : dir(lows);
  const hText = upBreak ? "آخرین سقف شکسته شده" : h > 0 ? "سقف بالاتر (HH)" : h < 0 ? "سقف پایین‌تر (LH)" : "سقف‌های برابر";
  const lText = downBreak ? "آخرین کف شکسته شده" : l > 0 ? "کف بالاتر (HL)" : l < 0 ? "کف پایین‌تر (LL)" : "کف‌های برابر";
  return { direction: h > 0 && l > 0 ? "up" : h < 0 && l < 0 ? "down" : "neutral", why: `${hText} و ${lText}` };
}
