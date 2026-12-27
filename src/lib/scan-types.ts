import type { RsiState } from "@/lib/analysis/indicators";
import type { ReversalSignal } from "@/lib/analysis/reversals";
import type { PriceZone, TrendDirection } from "@/lib/analysis/types";
import type { MarketType, Timeframe } from "@/lib/types";

/** RSI after the last closed candle; the browser adds the live price to it (see lib/rsi.ts). */
export type ScanRsi = ({ ok: true; time: number } & RsiState) | { ok: false; reason: string };

export type ScanItem =
  | {
      symbol: string;
      ok: true;
      direction: TrendDirection;
      strength: number;
      reason: string;
      lastClose: number;
      basedOnCandleTime: number;
      nearestSupport: PriceZone | null;
      nearestResistance: PriceZone | null;
      /** Bullish reversal pattern in the last few closed candles. */
      reversal: Pick<ReversalSignal, "pattern" | "time" | "status"> | null;
      rsi: ScanRsi;
    }
  | { symbol: string; ok: false; error: string; /** Temporary failure: worth asking again. */ retryable: boolean; rsi: ScanRsi };

export interface ScanResponse {
  market: MarketType;
  timeframe: Timeframe;
  generatedAt: number;
  results: ScanItem[];
}
