import type { TrendDirection } from "@/lib/analysis/types";
import type { Timeframe } from "@/lib/types";

/** The user picks ONE of these; they share no rules and never mix their signals. */
export type StrategyId = "patterns" | "mtf";
export const STRATEGY_IDS: readonly StrategyId[] = ["patterns", "mtf"] as const;
export const isStrategy = (v: unknown): v is StrategyId => v === "patterns" || v === "mtf";
export const STRATEGY: Record<StrategyId, { title: string; short: string; about: string }> = {
  patterns: {
    title: "استراتژی ۱: الگوهای قیمتی",
    short: "الگوهای قیمتی",
    about: "کوازیمودو روی حمایت و مقاومت، CHoCH / BOS و Liquidity Sweep، در تایم‌فریمی که انتخاب می‌کنی.",
  },
  mtf: {
    title: "استراتژی ۲: روند + حمایت و مقاومت",
    short: "روند + حمایت و مقاومت",
    about: "فقط وقتی روند روزانه و ۴ ساعته هم‌جهت باشند، ورود با تأیید برگشت در ۱ ساعته یا ۱۵ دقیقه.",
  },
};

export type PatternId = "quasimodo" | "structure" | "sweep";
export const PATTERN_IDS: readonly PatternId[] = ["quasimodo", "structure", "sweep"] as const;
export const PATTERN_NAME: Record<PatternId, string> = {
  quasimodo: "کوازیمودو",
  structure: "CHoCH / BOS",
  sweep: "Liquidity Sweep",
};

export type Side = "long" | "short";

export interface StrengthPart {
  name: string;
  points: number;
  max: number;
}

export interface FuturesSignal {
  side: Side;
  timeframe: Timeframe;
  /** Open time of the closed candle that completed the signal. */
  time: number;
  /** Close of that candle. */
  entry: number;
  stop: number;
  target: number;
  /** Possible gain divided by possible loss. */
  rr: number;
  /** Worst price that is still worth entering at. */
  limit: number;
  /** 0..100: how many of the rule's supporting factors are present. Not a win chance. */
  strength: number;
  parts: StrengthPart[];
  /** Short name, e.g. "CHoCH صعودی". */
  title: string;
  reasons: string[];
  /** The price area the signal is built on. */
  level: { low: number; high: number; name: string };
}

export interface TradeRecord {
  trades: number;
  wins: number;
  /** Sum of results after fees and slippage, in multiples of the risk. */
  sumR: number;
}
export const NO_RECORD: TradeRecord = { trades: 0, wins: 0, sumR: 0 };

/** Outcome of one rule on one coin. */
export interface RuleResult {
  /** A signal of the last few candles that is still open. */
  signal: FuturesSignal | null;
  /** Why there is no signal now. */
  note: string;
  record: TradeRecord;
}

export interface Check {
  label: string;
  /** null = not looked at, because an earlier condition already failed. */
  ok: boolean | null;
  detail: string;
}

export interface Zone {
  low: number;
  high: number;
  /** 0..100 */
  score: number;
  timeframe: Timeframe;
}

export type Alignment = "long" | "short" | null;

export interface MtfView {
  daily: TrendDirection | null;
  h4: TrendDirection | null;
  dailyWhy: string;
  h4Why: string;
  aligned: Alignment;
  supports: Zone[];
  resistances: Zone[];
  checks: Check[];
}

interface Base {
  symbol: string;
  ok: true;
  lastClose: number;
}
export type PatternsResult = Base & { strategy: "patterns"; timeframe: Timeframe; rules: Record<PatternId, RuleResult> };
export type MtfResult = Base & { strategy: "mtf"; view: MtfView; rule: RuleResult };
export type FuturesResult = PatternsResult | MtfResult | { symbol: string; ok: false; error: string; retryable: boolean };

export interface FuturesResponse {
  results: FuturesResult[];
  /** Same rules on large coins, per rule; null while it is still being computed. */
  pool: Record<string, TradeRecord> | null;
}
