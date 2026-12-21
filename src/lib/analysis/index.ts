import { TIMEFRAME_MS, type Candle, type Timeframe } from "@/lib/types";
import { detectLevels } from "./levels";
import { averageRange, findFractalSwings, zigzagPivots } from "./swings";
import { detectTrend } from "./trend";
import {
  DEFAULT_ANALYSIS_OPTIONS,
  type AnalysisOptions,
  type AnalysisResult,
} from "./types";

export * from "./types";

export class InsufficientDataError extends Error {
  constructor(have: number, need: number) {
    super(`داده کافی برای تحلیل وجود ندارد (${have} کندل بسته، حداقل ${need} لازم است).`);
    this.name = "InsufficientDataError";
  }
}

/**
 * Runs both strategies (structure trend + trend line, and support/resistance)
 * on CLOSED candles only. The forming candle must not be passed in.
 */
export function analyzeCandles(
  closed: Candle[],
  timeframe: Timeframe,
  opts: Partial<AnalysisOptions> = {},
): AnalysisResult {
  const o = { ...DEFAULT_ANALYSIS_OPTIONS, ...opts };
  if (closed.length < o.minCandles) throw new InsufficientDataError(closed.length, o.minCandles);

  const avgRange = averageRange(closed, o.trendWindow);
  const stepMs = TIMEFRAME_MS[timeframe];

  const pivots = zigzagPivots(closed, avgRange * o.zigzagRangeMultiple);
  const trend = detectTrend(closed, pivots, avgRange * 0.25, stepMs, o.trendWindow);

  const fractals = findFractalSwings(closed, o.fractalDepth);
  const levels = detectLevels(
    closed,
    fractals,
    avgRange * o.levelMergeRangeMultiple,
    o.maxZonesPerSide,
  );

  const last = closed[closed.length - 1];
  return {
    trend,
    levels,
    basedOnCandleTime: last.time,
    lastClose: last.close,
    averageRange: avgRange,
    candleCount: closed.length,
  };
}
