import type { TrendLine } from "@/lib/analysis/types";
import { TIMEFRAME_MS, type Candle, type Timeframe } from "@/lib/types";
import { MIN_CANDLES, readStructure, SWING, type Pivot } from "./structure";

/** Futures timeframes on which trend lines are searched, on the chart and on the main page. */
export const LINE_TIMEFRAMES = ["15m", "1h", "4h"] as const;
export type LineTimeframe = (typeof LINE_TIMEFRAMES)[number];
export const hasTrendLines = (tf: Timeframe): tf is LineTimeframe => (LINE_TIMEFRAMES as readonly string[]).includes(tf);

/** Closed candles that are searched. The chart and the main page use the same number, so they always agree. */
export const LINE_WINDOW = 150;
/** Closer touches than this many candles are one move, not two points of a line. */
const MIN_SPAN = 8;
/** A line is not continued further than this many times the distance between its two points. */
const MAX_EXTEND = 2;
/** ATRs a wick may miss the line by, or a close may go through it. */
const TOLERANCE = 0.3;
/** ATRs the line must rise or fall between its points; flatter is a support / resistance. */
const MIN_MOVE = 1;
/** A line further than this many ATRs from the price no longer matters. */
const MAX_DISTANCE = 8;

interface Candidate {
  a: Pivot;
  b: Pivot;
  touches: number;
  /** Price of the line at a candle. */
  at: (index: number) => number;
}

/**
 * Trend lines that still hold: at most one rising line under the lows and one falling line
 * over the highs. They do not depend on the trend verdict, so a neutral coin can have them too.
 * Valid = joins two confirmed swings and no later candle has CLOSED through it. A line with
 * more touches wins, then the one with the more recent second point, then the longer one.
 * `validated` = three or more touches; two points alone are only a possible line.
 */
export function findTrendLines(closed: Candle[], tf: LineTimeframe): TrendLine[] {
  const candles = closed.slice(-LINE_WINDOW);
  if (candles.length < MIN_CANDLES) return [];
  const { atr, pivots } = readStructure(candles, SWING);
  const last = candles.length - 1;
  const unit = atr[last];
  if (!(unit > 0)) return [];
  const tol = TOLERANCE * unit;

  const best = (direction: "up" | "down"): TrendLine | null => {
    const d = direction === "up" ? 1 : -1;
    const points = pivots.filter((p) => p.type === (direction === "up" ? "low" : "high"));
    let found: Candidate | null = null;
    for (let i = 0; i < points.length; i++) {
      for (let j = i + 1; j < points.length; j++) {
        const a = points[i];
        const b = points[j];
        const span = b.index - a.index;
        if (span < MIN_SPAN || last - b.index > MAX_EXTEND * span || d * (b.price - a.price) < MIN_MOVE * unit) continue;
        const at = (k: number): number => a.price + ((b.price - a.price) / span) * (k - a.index);
        const end = at(last + 1);
        if (!(end > 0) || d * (candles[last].close - end) > MAX_DISTANCE * unit) continue;
        let holds = true;
        for (let k = a.index; k <= last && holds; k++) holds = d * (candles[k].close - at(k)) >= -tol;
        if (!holds) continue;
        const touches = points.filter((p) => p.index >= a.index && Math.abs(p.price - at(p.index)) <= tol).length;
        const f = found as Candidate | null;
        if (!f || touches > f.touches || (touches === f.touches && b.index > f.b.index)) found = { a, b, touches, at };
      }
    }
    const chosen = found as Candidate | null;
    if (!chosen) return null;
    const { a, b, touches, at } = chosen;
    return {
      direction,
      from: { time: candles[a.index].time, price: a.price },
      to: { time: candles[b.index].time, price: b.price },
      extendedTo: { time: candles[last].time + TIMEFRAME_MS[tf], price: at(last + 1) },
      touches,
      validated: touches >= 3,
    };
  };
  return [best("up"), best("down")].filter((l) => l !== null);
}
