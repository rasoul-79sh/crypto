import { rsiNext } from "@/lib/analysis/indicators";
import type { ScanItem } from "@/lib/scan-types";
import { TIMEFRAME_MS, type Timeframe } from "@/lib/types";

/** Period of the RSI column in the coin tables (the chart has its own setting). */
export const TABLE_RSI_PERIOD = 14;

export interface RsiReading {
  /** null = no trustworthy value; `note` says why. */
  value: number | null;
  /** A candle has closed since and its analysis is still on the way. */
  updating: boolean;
  note: string | null;
}

/**
 * RSI of a table row right now: the server's averages after the last closed candle,
 * continued with the live price as the close of the forming candle.
 * Returns undefined while the coin has not been scanned yet.
 */
export function readRsi(item: ScanItem | undefined, price: number, timeframe: Timeframe, now: number): RsiReading | undefined {
  if (!item) return undefined;
  const none = (note: string): RsiReading => ({ value: null, updating: false, note });
  if (!item.rsi.ok) return none(item.rsi.reason);
  if (!(price > 0)) return none("قیمت لحظه‌ای در دسترس نیست.");
  // Candles that should have closed after the one the averages end on.
  const late = Math.floor((now - item.rsi.time) / TIMEFRAME_MS[timeframe]) - 1;
  if (late > 2) return none("کندل تازه‌ای از Toobit نرسیده است.");
  const value = rsiNext(item.rsi, price);
  if (!Number.isFinite(value)) return none("قیمت در کندل‌های اخیر تغییری نکرده است.");
  return { value, updating: late > 0, note: null };
}

export type RsiSort = "asc" | "desc" | null;

/** Click order: low→high, high→low, off. */
export const nextRsiSort = (s: RsiSort): RsiSort => (s === null ? "asc" : s === "asc" ? "desc" : null);

/** Sorts by RSI; coins without a valid RSI always go last, ties keep their volume rank. */
export function sortByRsi<T extends { symbol: string }>(rows: T[], readings: Record<string, RsiReading | undefined>, sort: RsiSort): T[] {
  if (!sort) return rows;
  const dir = sort === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = readings[a.symbol]?.value ?? null;
    const y = readings[b.symbol]?.value ?? null;
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    return (x - y) * dir;
  });
}
