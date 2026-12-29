import type { TrendDirection, TrendLine } from "@/lib/analysis/types";
import type { Timeframe } from "@/lib/types";
import type { LineTimeframe } from "./trendlines";

/** Closed candles the strategy looks at, per timeframe. */
export type Windows = Record<Timeframe, number>;

/**
 * ► Change these numbers to make the futures strategy look further back or less far.
 * The backtest on the futures page compares them with SHORT_WINDOWS.
 */
export const WINDOWS: Windows = { "1d": 60, "4h": 60, "1h": 50, "15m": 100 };
export const SHORT_WINDOWS: Windows = { "1d": 30, "4h": 30, "1h": 30, "15m": 30 };

export type Side = "long" | "short";

export interface StrengthPart {
  name: string;
  points: number;
  max: number;
}

export interface EntryZone {
  low: number;
  high: number;
  /** 0..100 */
  score: number;
  /** e.g. "حمایت ۴ ساعته". */
  name: string;
}

interface Plan {
  side: Side;
  entry: number;
  stop: number;
  target: number;
  /** What the target is, e.g. "مقاومت ۱ ساعته". */
  targetName: string;
  /** Possible gain divided by possible loss, both after fees and slippage. */
  rr: number;
  zone: EntryZone;
}

export interface FuturesSignal extends Plan {
  /** Open time of the closed 15m candle that completed the signal. */
  time: number;
  /** Worst price that is still worth entering at. */
  limit: number;
  /** 0..100: how many of the rule's supporting factors are present. Not a win chance. */
  strength: number;
  parts: StrengthPart[];
  title: string;
  reasons: string[];
}

/** Where to wait: the plan is what an entry at that zone would roughly look like. */
export interface WaitPlan extends Plan {
  /** Price is at the zone already; only the reversal candle is missing. */
  reached: boolean;
}

export interface TradeRecord {
  trades: number;
  wins: number;
  /** Sum of results after fees and slippage, in multiples of the risk. */
  sumR: number;
}
export const NO_RECORD: TradeRecord = { trades: 0, wins: 0, sumR: 0 };

export interface Check {
  label: string;
  /** null = no opinion, or not looked at because an earlier condition failed. */
  ok: boolean | null;
  detail: string;
}

export interface TrendReading {
  direction: TrendDirection;
  why: string;
}
export type Trends = Record<"1d" | "4h" | "1h", TrendReading | null>;

export interface FuturesView {
  trends: Trends;
  /** The only direction that may be traded; null = daily and 4h disagree. */
  side: Side | null;
  /** A signal of the last few candles that is still open. */
  signal: FuturesSignal | null;
  wait: WaitPlan | null;
  /** Why there is no signal now. */
  note: string;
  checks: Check[];
  record: TradeRecord;
}

/** Trend lines that hold right now, per timeframe; the same ones the chart draws. */
export type TrendLines = Record<LineTimeframe, TrendLine[]>;

/** `lines` is also there for a coin that is too new for the strategy. */
export type FuturesResult =
  | ({ symbol: string; ok: true; lastClose: number; lines: TrendLines } & FuturesView)
  | { symbol: string; ok: false; error: string; retryable: boolean; lines?: TrendLines };

export interface BacktestComparison {
  coins: number;
  days: number;
  current: TradeRecord;
  short: TradeRecord;
}

export interface FuturesResponse {
  results: FuturesResult[];
  /** The rule on large coins with both window sets; null while it is still being computed. */
  backtest: BacktestComparison | null;
}
