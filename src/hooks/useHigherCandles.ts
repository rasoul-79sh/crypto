"use client";

import { useEffect, useState } from "react";
import { HIGHER_TIMEFRAMES } from "@/lib/analysis/pivots";
import { msUntilNextClose } from "@/lib/candles";
import { fetchJson } from "@/lib/fetch-json";
import type { Candle, KlinesResponse, MarketType, Timeframe } from "@/lib/types";

export type HigherCandles = Partial<Record<Timeframe, Candle[]>>;

const NONE: HigherCandles = {};
const RETRY_MS = 30_000;

/**
 * Closed candles of the higher timeframes that confirm S/R zones on `timeframe`.
 * Reloaded when one of them closes; a failed download is reported and tried again,
 * and the chart keeps working without it.
 */
export function useHigherCandles(market: MarketType, symbol: string, timeframe: Timeframe) {
  const key = `${market}|${symbol}|${timeframe}`;
  const [state, setState] = useState<{ key: string; candles: HigherCandles; failed: Timeframe[] }>({ key, candles: NONE, failed: [] });

  useEffect(() => {
    const wanted = HIGHER_TIMEFRAMES[timeframe];
    if (wanted.length === 0) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;

    const load = async () => {
      const settled = await Promise.allSettled(
        wanted.map((tf) =>
          fetchJson<KlinesResponse>(`/api/klines?market=${market}&symbol=${encodeURIComponent(symbol)}&tf=${tf}`, controller.signal),
        ),
      );
      if (controller.signal.aborted) return;
      const loaded: HigherCandles = {};
      const failed: Timeframe[] = [];
      settled.forEach((r, i) => {
        if (r.status === "fulfilled") loaded[wanted[i]] = r.value.closed;
        else failed.push(wanted[i]);
      });
      setState((s) => ({ key, candles: s.key === key ? { ...s.candles, ...loaded } : loaded, failed }));
      const nextClose = Math.min(...wanted.map((tf) => msUntilNextClose(tf))) + 5_000;
      timer = setTimeout(load, failed.length > 0 ? RETRY_MS : nextClose);
    };
    load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [market, symbol, timeframe, key]);

  return state.key === key ? { candles: state.candles, failed: state.failed } : { candles: NONE, failed: [] as Timeframe[] };
}
