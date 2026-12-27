"use client";

import { useEffect, useState } from "react";
import { fetchJson } from "@/lib/fetch-json";
import type { SpotSignal } from "@/lib/signal/types";
import { msUntilNextClose } from "@/lib/candles";
import type { Timeframe } from "@/lib/types";
import { onWake } from "@/lib/wake";

const POOL_POLL_MS = 4_000;
const RETRY_MS = 20_000;

/** The spot verdict of one coin, renewed after every candle close. `symbol` null = off. */
export function useSpotSignal(symbol: string | null, timeframe: Timeframe) {
  const key = `${symbol}|${timeframe}`;
  const [state, setState] = useState<{ key: string; signal: SpotSignal | null; error: string | null }>({ key, signal: null, error: null });

  useEffect(() => {
    if (!symbol) return;
    let controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      clearTimeout(timer);
      controller.abort();
      const mine = (controller = new AbortController());
      let next = RETRY_MS;
      try {
        const signal = await fetchJson<SpotSignal>(`/api/signal?symbol=${encodeURIComponent(symbol)}&tf=${timeframe}`, mine.signal);
        if (mine.signal.aborted) return;
        setState({ key, signal, error: null });
        next = signal.pool ? msUntilNextClose(timeframe) + 6_000 : POOL_POLL_MS;
      } catch (err) {
        if (mine.signal.aborted) return;
        setState((s) => ({ key, signal: s.key === key ? s.signal : null, error: (err as Error).message }));
      }
      timer = setTimeout(load, next);
    };
    void load();
    const off = onWake(() => void load());
    return () => {
      off();
      controller.abort();
      clearTimeout(timer);
    };
  }, [symbol, timeframe, key]);

  return state.key === key ? state : { key, signal: null, error: null };
}
