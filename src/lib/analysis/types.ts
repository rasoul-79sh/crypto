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

/** One explainable component of a zone's 0–100 score. */
export interface ZoneScorePart {
  id: "touches" | "reaction" | "volume" | "recency" | "hold" | "mtf" | "pivot";
  /** Persian name shown to the user. */
  name: string;
  points: number;
  max: number;
}

export interface PriceZone {
  id: string;
  kind: ZoneKind;
  low: number;
  high: number;
  center: number;
  /** Swing points that formed this zone. */
  swingCount: number;
  /** Separate visits that ended in a real rejection (weak visits are not counted). */
  touches: number;
  /** Decisive closes through the zone. */
  breaks: number;
  /** Validity score, 0..100. */
  strength: number;
  /** Where the score comes from (points already scaled so that they sum to `strength`). */
  scoreParts: ZoneScorePart[];
  /** Average distance price moved away after a rejection, in ATRs. */
  avgReactionAtr: number;
  /** Volume at the rejections relative to normal volume (1 = normal); null when unknown. */
  relativeVolume: number | null;
  /** Was the opposite role before being broken, and has since been confirmed from this side. */
  flipped: boolean;
  /** Price is inside the zone right now. */
  testing: boolean;
  /** Timeframes that confirm the zone, e.g. ["1h", "4h"]. */
  timeframes: string[];
  /** Classic pivot (P, R1, S1, …) that falls in the zone. */
  pivotLabel: string | null;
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

export type SrSensitivity = "low" | "medium" | "high";

/** Closed candles of a higher timeframe, used to confirm S/R zones. */
export interface HigherTimeframe {
  label: string;
  candles: Candle[];
}

export interface AnalysisOptions {
  /** ZigZag reversal threshold as a multiple of the average candle range. */
  zigzagRangeMultiple: number;
  /** low = only the strongest zones, high = more (and weaker) zones. */
  srSensitivity: SrSensitivity;
  maxZonesPerSide: number;
  /** Higher timeframes for S/R confluence; empty = single timeframe. */
  higher: HigherTimeframe[];
  /** Minimum closed candles needed before any conclusion is drawn. */
  minCandles: number;
  /** How many of the latest closed candles the trend decision looks at. */
  trendWindow: number;
}

export const DEFAULT_ANALYSIS_OPTIONS: AnalysisOptions = {
  zigzagRangeMultiple: 2.5,
  srSensitivity: "medium",
  maxZonesPerSide: 4,
  higher: [],
  minCandles: 60,
  trendWindow: 100,
};

export type { Candle };
