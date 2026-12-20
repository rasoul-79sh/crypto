/** Shared domain types used by both server and client code. */

export type MarketType = "spot" | "futures";

export const MARKET_TYPES: readonly MarketType[] = ["spot", "futures"] as const;

export function isMarketType(value: unknown): value is MarketType {
  return value === "spot" || value === "futures";
}

export type Timeframe = "15m" | "1h" | "4h" | "1d";

export const TIMEFRAMES: readonly Timeframe[] = ["15m", "1h", "4h", "1d"] as const;

export const TIMEFRAME_MS: Record<Timeframe, number> = {
  "15m": 15 * 60_000,
  "1h": 60 * 60_000,
  "4h": 4 * 60 * 60_000,
  "1d": 24 * 60 * 60_000,
};

export const TIMEFRAME_LABEL: Record<Timeframe, string> = {
  "15m": "۱۵ دقیقه",
  "1h": "۱ ساعت",
  "4h": "۴ ساعت",
  "1d": "روزانه",
};

export function isTimeframe(value: unknown): value is Timeframe {
  return typeof value === "string" && (TIMEFRAMES as readonly string[]).includes(value);
}

/** A tradable market listed on Toobit, already ranked by 24h liquidity. */
export interface MarketSummary {
  market: MarketType;
  /** Exchange symbol id, e.g. `BTCUSDT` (spot) or `BTC-SWAP-USDT` (futures). */
  symbol: string;
  /** Underlying coin, e.g. `BTC`. */
  base: string;
  quote: string;
  /** Human readable coin name when Toobit provides one. */
  name: string;
  rank: number;
  lastPrice: number;
  openPrice: number;
  high24h: number;
  low24h: number;
  /** 24h change in percent (e.g. 2.5 = +2.5%). */
  changePercent24h: number;
  /** 24h base-asset volume (contracts converted to coins for futures). */
  baseVolume24h: number;
  /** 24h quote volume (USDT). Used for ranking. */
  quoteVolume24h: number;
  tickSize: number;
  /** Futures only: coins per contract. 1 for spot. */
  contractMultiplier: number;
}

export interface MarketsResponse {
  market: MarketType;
  updatedAt: number;
  totalTradable: number;
  items: MarketSummary[];
}

/** A single OHLCV candle. `time` is the open time in milliseconds (UTC). */
export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface KlinesResponse {
  market: MarketType;
  symbol: string;
  timeframe: Timeframe;
  /** Only candles whose interval has fully elapsed. */
  closed: Candle[];
  /** The candle still forming, if the exchange returned one. */
  forming: Candle | null;
  fetchedAt: number;
}

export interface ApiError {
  error: string;
  code?: string;
}
