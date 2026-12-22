"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { LiveTicker } from "@/hooks/useLiveTickers";
import { readRsi, type RsiReading } from "@/lib/rsi";
import type { ScanItem } from "@/lib/scan-types";
import type { MarketSummary, Timeframe } from "@/lib/types";

const SNAPSHOT_MS = 10_000;

export type RsiReadings = Record<string, RsiReading | undefined>;

/**
 * RSI of every listed coin.
 * - `snapshot`: all coins, refreshed every 10 s. Used for sorting, so rows do not jump each second.
 * - `live`: the same, with coins on screen following their live price.
 */
export function useRsiReadings(
  items: MarketSummary[] | undefined,
  updatedAt: number,
  results: Record<string, ScanItem>,
  timeframe: Timeframe,
  live: Record<string, LiveTicker>,
): { snapshot: RsiReadings; live: RsiReadings } {
  // Newest streamed price per coin, kept after the row leaves the screen.
  const streamed = useRef<Record<string, LiveTicker>>({});
  useEffect(() => {
    Object.assign(streamed.current, live);
  }, [live]);

  const [snap, setSnap] = useState<{ now: number; prices: Record<string, LiveTicker> }>(() => ({ now: Date.now(), prices: {} }));
  useEffect(() => {
    const id = setInterval(() => setSnap({ now: Date.now(), prices: { ...streamed.current } }), SNAPSHOT_MS);
    return () => clearInterval(id);
  }, []);

  const snapshot = useMemo(() => {
    const out: RsiReadings = {};
    for (const m of items ?? []) {
      const s = snap.prices[m.symbol];
      const price = s && s.updatedAt > updatedAt ? s.price : m.lastPrice;
      out[m.symbol] = readRsi(results[m.symbol], price, timeframe, snap.now);
    }
    return out;
  }, [items, updatedAt, results, timeframe, snap]);

  const liveReadings = useMemo(() => {
    const out: RsiReadings = { ...snapshot };
    for (const [symbol, t] of Object.entries(live)) {
      if (symbol in out) out[symbol] = readRsi(results[symbol], t.price, timeframe, snap.now);
    }
    return out;
  }, [snapshot, live, results, timeframe, snap.now]);

  return { snapshot, live: liveReadings };
}
