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
