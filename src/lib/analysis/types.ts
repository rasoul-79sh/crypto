import type { Candle } from "@/lib/types";

export type SwingType = "high" | "low";

export interface SwingPoint {
  /** Index into the closed-candle array the analysis ran on. */
  index: number;
  time: number;
  price: number;
  type: SwingType;
}

export type TrendDirection = "up" | "down" | "neutral";

export type StructureLabel = "HH" | "LH" | "EH" | "HL" | "LL" | "EL";

export interface LabeledSwing extends SwingPoint {
  label: StructureLabel | null;
}

export interface TrendLinePoint {
  time: number;
  price: number;
}

export interface TrendLine {
  direction: "up" | "down";
  /** First anchor pivot. */
  from: TrendLinePoint;
  /** Second anchor pivot. */
  to: TrendLinePoint;
  /** Projection to the latest candle (including the forming one). */
  extendedTo: TrendLinePoint;
  /** How many separate times price touched the line. */
  touches: number;
  /** false when no candle-validated line exists and the line is only the last two pivots. */
  validated: boolean;
}

/** One of the independent checks that vote on the trend. */
export interface TrendSignal {
  id: "structure" | "ema" | "adx" | "regression";
  /** Persian name shown to the user. */
  name: string;
  /** +1 bullish, -1 bearish, 0 no opinion. */
  vote: -1 | 0 | 1;
  /** How much this check counts in the final score. */
  weight: number;
  /** Persian one-line explanation with the numbers behind the vote. */
  detail: string;
}

export interface TrendResult {
  direction: TrendDirection;
  /** 0..1 — how much of the total vote agrees with the direction (0 when neutral). */
  strength: number;
  /** Weighted sum of the votes (−maxScore … +maxScore). */
  score: number;
  maxScore: number;
  /** The individual checks behind the decision. */
  signals: TrendSignal[];
  /** How many closed candles the decision looked at. */
  windowCandles: number;
  /** Persian explanation of why this direction was chosen. */
  reason: string;
  swings: LabeledSwing[];
  trendLine: TrendLine | null;
  lastSwingHigh: SwingPoint | null;
  lastSwingLow: SwingPoint | null;
}

export type ZoneKind = "support" | "resistance";

export interface PriceZone {
  id: string;
  kind: ZoneKind;
  low: number;
  high: number;
  center: number;
  /** Swing points that formed this zone. */
  swingCount: number;
  /** Number of separate times price came back into the zone. */
  touches: number;
  strength: number;
  /** Time of the earliest pivot of the zone — the drawing starts here and extends right. */
  startTime: number;
  lastTouchTime: number;
  /** Distance from the last closed price to the nearest edge, in percent. */
  distancePercent: number;
}

export interface LevelsResult {
  supports: PriceZone[];
  resistances: PriceZone[];
}

export interface AnalysisResult {
  trend: TrendResult;
  levels: LevelsResult;
  /** Open time of the last closed candle the analysis used. */
  basedOnCandleTime: number;
  lastClose: number;
  averageRange: number;
  candleCount: number;
}

export interface AnalysisOptions {
  /** ZigZag reversal threshold as a multiple of the average candle range. */
  zigzagRangeMultiple: number;
  /** Bars on each side required for a fractal swing (used for S/R). */
  fractalDepth: number;
  /** Clustering radius for S/R levels, as a multiple of the average candle range. */
  levelMergeRangeMultiple: number;
  maxZonesPerSide: number;
  /** Minimum closed candles needed before any conclusion is drawn. */
  minCandles: number;
  /** How many of the latest closed candles the trend decision looks at. */
  trendWindow: number;
}

export const DEFAULT_ANALYSIS_OPTIONS: AnalysisOptions = {
  zigzagRangeMultiple: 2.5,
  fractalDepth: 3,
  levelMergeRangeMultiple: 0.6,
  maxZonesPerSide: 4,
  minCandles: 60,
  trendWindow: 100,
};

export type { Candle };
