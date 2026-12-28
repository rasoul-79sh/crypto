import type { Timeframe } from "@/lib/types";
import type { BacktestStats, Estimate } from "./backtest";
import type { Evaluation } from "./engine";

export type Verdict = "buy" | "wait" | "avoid";

export interface SpotSignal extends Evaluation {
  symbol: string;
  timeframe: Timeframe;
  /** Open time of the last closed candle used. */
  basedOnCandleTime: number;
  verdict: Verdict;
  estimate: Estimate;
  stats: BacktestStats;
  /** Same rule on large coins; null while it is still being computed. */
  pool: BacktestStats | null;
}

/** What the coin list needs of a signal. */
export type SignalSummary =
  | {
      symbol: string;
      ok: true;
      verdict: Verdict;
      /** 0..1 */
      chance: number;
      plan: { stop: number; target: number } | null;
      /** Nearest price to wait for; null when there is none. */
      waitFor: number | null;
    }
  | { symbol: string; ok: false; error: string; retryable: boolean };
