"use client";

import { useEffect, useState } from "react";
import { msUntilNextClose } from "@/lib/candles";
import { fetchJson } from "@/lib/fetch-json";
import type { ScanItem, ScanResponse } from "@/lib/scan-types";
import type { MarketType, Timeframe } from "@/lib/types";

const CHUNK = 20;

/**
 * Runs the server-side analysis for every listed symbol in chunks, so results
 * appear progressively. Re-runs automatically right after each candle close
 * of the selected timeframe (that is when the structure can change).
 */
export function useScan(market: MarketType, timeframe: Timeframe, symbols: string[]) {
  // Results are tagged with the market+timeframe they belong to, so switching
  // timeframe never shows stale trends from another timeframe.
  const scope = `${market}:${timeframe}`;
  const [store, setStore] = useState<{ scope: string; results: Record<string, ScanItem> }>({
    scope,
    results: {},
  });
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [error, setError] = useState<string | null>(null);
  const [scanTick, setScanTick] = useState(0);
  const key = symbols.join(",");

  // Schedule a rescan after each candle close.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const arm = () => {
      timer = setTimeout(() => {
        setScanTick((t) => t + 1);
        arm();
      }, msUntilNextClose(timeframe) + 5_000);
    };
    arm();
    return () => clearTimeout(timer);
  }, [timeframe]);

  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    const list = key.split(",");
    let cancelled = false;

    (async () => {
      setProgress({ done: 0, total: list.length });
      setError(null);
      for (let i = 0; i < list.length; i += CHUNK) {
        if (cancelled) return;
        const chunk = list.slice(i, i + CHUNK);
        try {
          const res = await fetchJson<ScanResponse>(
            `/api/analysis?market=${market}&tf=${timeframe}&symbols=${encodeURIComponent(chunk.join(","))}`,
            controller.signal,
          );
          if (cancelled) return;
          setStore((prev) => {
            const next = prev.scope === scope ? { ...prev.results } : {};
            for (const r of res.results) next[r.symbol] = r;
            return { scope, results: next };
          });
        } catch (err) {
          if (cancelled || err instanceof DOMException) return;
          setError((err as Error).message);
        }
        setProgress({ done: Math.min(i + CHUNK, list.length), total: list.length });
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [market, timeframe, key, scanTick, scope]);

  const results = store.scope === scope ? store.results : {};
  return { results, progress, error };
}
