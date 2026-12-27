"use client";

import { useEffect, useState } from "react";
import { useStreamStatus } from "@/hooks/useStreamStatus";
import { fetchJson } from "@/lib/fetch-json";
import type { MarketsResponse, MarketType } from "@/lib/types";
import { onWake } from "@/lib/wake";

const REFRESH_MS = 60_000;
/** Without a live connection the prices come from this list, so it is refreshed more often. */
const REFRESH_OFFLINE_MS = 15_000;
const RETRY_MS = 5_000;

/**
 * Top-500 list for one market, refreshed every minute (prices tick live via WebSocket).
 * `initial` = the first coins, already in the HTML sent by the server; `partial` is true
 * while only those are known.
 */
export function useMarkets(market: MarketType, initial: MarketsResponse | null = null) {
  const [full, setFull] = useState<MarketsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const offline = useStreamStatus() === "reconnecting";

  useEffect(() => {
    let cancelled = false;
    let controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    // Callers remount this hook per market (React `key`), so no reset is needed here.
    const load = async () => {
      clearTimeout(timer);
      controller.abort();
      const mine = (controller = new AbortController());
      let next = offline ? REFRESH_OFFLINE_MS : REFRESH_MS;
      try {
        const res = await fetchJson<MarketsResponse>(`/api/markets/${market}`, mine.signal);
        if (!mine.signal.aborted) {
          setFull(res);
          setError(null);
        }
      } catch (err) {
        if (!mine.signal.aborted) setError((err as Error).message);
        next = RETRY_MS;
      }
      if (cancelled || mine.signal.aborted) return;
      setLoading(false);
      timer = setTimeout(load, next);
    };
    void load();
    const offWake = onWake(() => void load());
    return () => {
      cancelled = true;
      offWake();
      controller.abort();
      clearTimeout(timer);
    };
  }, [market, offline]);

  return { data: full ?? initial, partial: !full && !!initial, error, loading };
}
