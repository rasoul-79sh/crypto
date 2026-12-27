"use client";

import { useEffect, useRef, useState } from "react";
import { msUntilNextClose } from "@/lib/candles";
import { fetchJson } from "@/lib/fetch-json";
import type { ScanItem, ScanResponse } from "@/lib/scan-types";
import { TIMEFRAME_MS, type MarketType, type Timeframe } from "@/lib/types";
import { onWake } from "@/lib/wake";

const CHUNK = 20;
const MAX_RETRIES = 6;

/** Final for this candle? Failed downloads and coins whose newest candle is missing are asked again. */
function isSettled(r: ScanItem, timeframe: Timeframe): boolean {
  if (!r.ok) return !r.retryable;
  return r.basedOnCandleTime + 2 * TIMEFRAME_MS[timeframe] > Date.now();
}

/**
 * Runs the server-side analysis for every listed symbol in chunks, so results
 * appear progressively. Re-runs automatically right after each candle close
 * of the selected timeframe (that is when the structure can change).
 *
 * The market list is refreshed every minute and its order (volume rank) keeps
 * changing; that must not restart the scan, so only coins that have not been
 * scanned since the last candle close are requested. `focus` marks the timeframe
 * the user is looking at, which is downloaded first.
 */
export function useScan(market: MarketType, timeframe: Timeframe, symbols: string[], focus = false) {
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
  const [retryTick, setRetryTick] = useState(0);

  const ranked = useRef(symbols);
  const focused = useRef(focus);
  useEffect(() => {
    ranked.current = symbols;
    focused.current = focus;
  });
  /** Which coins are in the list, whatever their order. */
  const members = [...symbols].sort().join(",");
  const round = useRef({ id: "", done: new Set<string>(), retries: 0 });

  // Timers stop while a phone is locked or in another app: catch up when the page is back.
  useEffect(() => {
    let candle = Math.floor(Date.now() / TIMEFRAME_MS[timeframe]);
    return onWake(() => {
      const now = Math.floor(Date.now() / TIMEFRAME_MS[timeframe]);
      if (now !== candle) {
        candle = now;
        setScanTick((t) => t + 1);
      } else if (ranked.current.some((s) => !round.current.done.has(s))) {
        round.current.retries = 0;
        setRetryTick((t) => t + 1);
      }
    });
  }, [timeframe]);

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
    if (!members) return;
    const id = `${scope}|${scanTick}`;
    if (round.current.id !== id) round.current = { id, done: new Set(), retries: 0 };
    const current = round.current;
    const all = ranked.current;
    const list = all.filter((s) => !current.done.has(s)); // most traded coins first
    const controller = new AbortController();
    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;

    (async () => {
      const skipped = all.length - list.length;
      setProgress({ done: skipped, total: all.length });
      setError(null);
      for (let i = 0; i < list.length; i += CHUNK) {
        if (cancelled) return;
        const chunk = list.slice(i, i + CHUNK);
        try {
          const res = await fetchJson<ScanResponse>(
            `/api/analysis?market=${market}&tf=${timeframe}&symbols=${encodeURIComponent(chunk.join(","))}${focused.current ? "&focus=1" : ""}`,
            controller.signal,
          );
          if (cancelled) return;
          for (const r of res.results) if (isSettled(r, timeframe)) current.done.add(r.symbol);
          setStore((prev) => {
            const next = prev.scope === scope ? { ...prev.results } : {};
            for (const r of res.results) next[r.symbol] = r;
            return { scope, results: next };
          });
        } catch (err) {
          if (cancelled || err instanceof DOMException) return;
          setError((err as Error).message);
        }
        setProgress({ done: skipped + Math.min(i + CHUNK, list.length), total: all.length });
      }
      if (cancelled || current.retries >= MAX_RETRIES || list.every((s) => current.done.has(s))) return;
      const delay = Math.min(30_000 * 2 ** current.retries, 300_000);
      current.retries++;
      retryTimer = setTimeout(() => setRetryTick((t) => t + 1), delay);
    })();

    return () => {
      cancelled = true;
      controller.abort();
      clearTimeout(retryTimer);
    };
  }, [market, timeframe, members, scanTick, retryTick, scope]);

  const results = store.scope === scope ? store.results : NO_RESULTS;
  return { results, progress, error };
}

const NO_RESULTS: Record<string, ScanItem> = {};
