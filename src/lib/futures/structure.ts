import { atr, ema, linearRegression } from "@/lib/analysis/indicators";
import type { Candle } from "@/lib/types";
import type { TrendReading } from "./types";

export interface Pivot {
  type: "high" | "low";
  index: number;
  price: number;
  /** Candle whose close confirmed the pivot. Nothing may use it earlier. */
  confirmedAt: number;
  /** First candle that CLOSED beyond it. */
  brokenAt: number | null;
}

export interface Structure {
  atr: number[];
  pivots: Pivot[];
}

/**
 * Market structure in one forward pass. What is said about candle i depends on candles
 * 0..i only, so adding candles never changes an earlier answer (no repainting).
 * A swing is confirmed once price has turned back by `multiple` ATRs.
 */
export function readStructure(candles: Candle[], multiple: number): Structure {
  const raw = atr(candles, 14);
  const out: Structure = { atr: [], pivots: [] };
  if (candles.length === 0) return out;
  let sum = 0;
  let hi = 0;
  let lo = 0;
  let leg: 1 | -1 | 0 = 0;
  let lastHigh: Pivot | null = null;
  let lastLow: Pivot | null = null;

  const confirm = (type: Pivot["type"], index: number, at: number) => {
    const p: Pivot = { type, index, price: type === "high" ? candles[index].high : candles[index].low, confirmedAt: at, brokenAt: null };
    out.pivots.push(p);
    if (type === "high") lastHigh = p;
    else lastLow = p;
  };
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    sum += c.high - c.low;
    const unit = raw[i] > 0 ? raw[i] : sum / (i + 1);
    out.atr.push(unit);

    const h = lastHigh as Pivot | null;
    const l = lastLow as Pivot | null;
    if (h && h.brokenAt === null && c.close > h.price) h.brokenAt = i;
    else if (l && l.brokenAt === null && c.close < l.price) l.brokenAt = i;

    const turn = unit * multiple;
    if (leg >= 0 && c.high >= candles[hi].high) hi = i;
    else if (leg === 1 && candles[hi].high - c.low >= turn) {
      confirm("high", hi, i);
      leg = -1;
      lo = i;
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
  }
  return out;
}

/** ATRs price must turn back before a swing counts. */
export const SWING = 2;
/** Fewer closed candles than this say nothing about a trend. */
export const MIN_CANDLES = 30;

/**
 * Trend of exactly the given candles, from three independent votes:
 * structure (2 points): HH + HL = up, LH + LL = down; a close beyond the last swing counts as the new one;
 * slope (1): a straight line through the closes, if the move is clean and larger than 2 ATR;
 * average (1): price above a rising EMA 20, or below a falling one.
 * A direction needs 2 points and must not contradict the structure.
 */
export function readTrend(candles: Candle[]): TrendReading | null {
  if (candles.length < MIN_CANDLES) return null;
  const s = readStructure(candles, SWING);
  const last = candles.length - 1;
  const unit = s.atr[last];
  const closes = candles.map((c) => c.close);

  const highs = s.pivots.filter((p) => p.type === "high").slice(-2);
  const lows = s.pivots.filter((p) => p.type === "low").slice(-2);
  let structure = 0;
  let sText = "سقف و کف کافی نیست";
  if (highs.length === 2 && lows.length === 2) {
    const dir = ([a, b]: Pivot[]) => (b.price > a.price + 0.25 * unit ? 1 : b.price < a.price - 0.25 * unit ? -1 : 0);
    const h = highs[1].brokenAt !== null ? 1 : dir(highs);
    const l = lows[1].brokenAt !== null ? -1 : dir(lows);
    structure = h > 0 && l > 0 ? 1 : h < 0 && l < 0 ? -1 : 0;
    sText = structure > 0 ? "سقف و کف‌ها بالاتر می‌روند" : structure < 0 ? "سقف و کف‌ها پایین‌تر می‌روند" : "سقف و کف‌ها هم‌جهت نیستند";
  }

  const reg = linearRegression(closes);
  const clean = reg !== null && reg.r2 >= 0.3 && (Math.abs(reg.movePercent) / 100) * closes[last] >= 2 * unit;
  const slope = clean ? Math.sign(reg.movePercent) : 0;

  const e = ema(closes, 20);
  const rise = e[last] - e[last - 5];
  const average = closes[last] > e[last] && rise > 0 ? 1 : closes[last] < e[last] && rise < 0 ? -1 : 0;

  const score = 2 * structure + slope + average;
  const word = (v: number, up: string, down: string, none: string) => (v > 0 ? up : v < 0 ? down : none);
  return {
    direction: score >= 2 && structure >= 0 ? "up" : score <= -2 && structure <= 0 ? "down" : "neutral",
    why: `${sText}، شیب کلی ${word(slope, "رو به بالا", "رو به پایین", "نامشخص")}، قیمت ${word(average, "بالای میانگین ۲۰", "زیر میانگین ۲۰", "بدون جهت نسبت به میانگین ۲۰")}`,
  };
}
