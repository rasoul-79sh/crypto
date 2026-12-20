import type { PriceZone, TrendDirection } from "@/lib/analysis/types";
import type { MarketType, Timeframe } from "@/lib/types";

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
    }
  | { symbol: string; ok: false; error: string };

export interface ScanResponse {
  market: MarketType;
  timeframe: Timeframe;
  generatedAt: number;
  results: ScanItem[];
}
