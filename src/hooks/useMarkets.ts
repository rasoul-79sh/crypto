"use client";

import { useEffect, useState } from "react";
import { fetchJson } from "@/lib/fetch-json";
import type { MarketsResponse, MarketType } from "@/lib/types";

const REFRESH_MS = 60_000;

/** Top-100 list for one market, refreshed every minute (prices tick live via WebSocket). */
export function useMarkets(market: MarketType) {
  const [data, setData] = useState<MarketsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    let controller = new AbortController();
    // Callers remount this hook per market (React `key`), so no reset is needed here.
    const load = async () => {
      controller.abort();
      controller = new AbortController();
      try {
        const res = await fetchJson<MarketsResponse>(`/api/markets/${market}`, controller.signal);
        if (!cancelled) {
          setData(res);
          setError(null);
        }
      } catch (err) {
        if (!cancelled && !(err instanceof DOMException)) setError((err as Error).message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    const timer = setInterval(load, REFRESH_MS);
    return () => {
      cancelled = true;
      controller.abort();
      clearInterval(timer);
    };
  }, [market]);

  return { data, error, loading };
}
