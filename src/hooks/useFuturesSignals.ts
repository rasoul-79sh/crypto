"use client";

import { useEffect, useRef, useState } from "react";
import { msUntilNextClose } from "@/lib/candles";
import { fetchJson } from "@/lib/fetch-json";
import type { FuturesResponse, FuturesResult, StrategyId, TradeRecord } from "@/lib/futures/types";
import { TIMEFRAME_MS, type Timeframe } from "@/lib/types";
import { onWake } from "@/lib/wake";

const CHUNK = 10;
const RETRY_MS = 15_000;
const POOL_POLL_MS = 5_000;

export interface FuturesSignals {
  results: Record<string, FuturesResult>;
  pool: Record<string, TradeRecord> | null;
  error: string | null;
}
const NONE: FuturesSignals = { results: {}, pool: null, error: null };

/**
 * Signals of the chosen strategy only. Coins on screen come first, the rest follow; everything is
 * asked again after a candle close. Results are tagged with their strategy, so switching never
 * shows a signal of the other one. `focus` = a coin page, served before bulk work.
 */
export function useFuturesSignals(symbols: string[], visible: string[], strategy: StrategyId, timeframe: Timeframe, focus = false): FuturesSignals {
  // Strategy 2 has fixed timeframes; its smallest one decides when to look again.
  const tf: Timeframe = strategy === "mtf" ? "15m" : timeframe;
  const scope = `${strategy}:${tf}`;
  const [store, setStore] = useState<{ scope: string; data: FuturesSignals }>({ scope, data: NONE });
  const [round, setRound] = useState(0);
  const order = useRef({ symbols, visible });
  useEffect(() => {
    order.current = { symbols, visible };
  });
  /** Which coins are in the list, whatever their order. */
  const members = [...symbols].sort().join(",");
  const done = useRef({ id: "", symbols: new Set<string>() });

  // A new round after each candle close, also when a phone slept through it.
  useEffect(() => {
    const candle = () => Math.floor((Date.now() - 6_000) / TIMEFRAME_MS[tf]);
    let seen = candle();
    let timer: ReturnType<typeof setTimeout>;
    const check = () => {
      clearTimeout(timer);
      if (candle() !== seen) {
        seen = candle();
        setRound((r) => r + 1);
      }
      timer = setTimeout(check, msUntilNextClose(tf) + 6_500);
    };
    check();
    const off = onWake(check);
    return () => {
      off();
      clearTimeout(timer);
    };
  }, [tf]);

  useEffect(() => {
    if (!members) return;
    const id = `${scope}|${round}`;
    if (done.current.id !== id) done.current = { id, symbols: new Set() };
    const finished = done.current.symbols;
    const controller = new AbortController();
    const { signal } = controller;
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const put = (change: (prev: FuturesSignals) => FuturesSignals) =>
      setStore((prev) => ({ scope, data: change(prev.scope === scope ? prev.data : NONE) }));

    (async () => {
      let pool = false;
      while (!signal.aborted) {
        const { symbols: all, visible: onScreen } = order.current;
        const open = [...new Set([...onScreen, ...all])].filter((s) => !finished.has(s));
        if (open.length === 0 && pool) return;
        // Without open coins this only asks whether the track record is ready.
        const chunk = open.slice(0, CHUNK);
        let pauseMs = open.length === 0 ? POOL_POLL_MS : 0;
        try {
          const url = `/api/futures-signals?strategy=${strategy}&tf=${tf}&symbols=${encodeURIComponent(chunk.join(","))}${focus ? "&focus=1" : ""}`;
          const res = await fetchJson<FuturesResponse>(url, signal);
          if (signal.aborted) return;
          pool = res.pool !== null;
          const retry = new Set(res.results.filter((r) => !r.ok && r.retryable).map((r) => r.symbol));
          for (const s of chunk) if (!retry.has(s)) finished.add(s);
          if (retry.size > 0) pauseMs = RETRY_MS;
          put((prev) => {
            const results = { ...prev.results };
            for (const r of res.results) if (r.ok || !results[r.symbol]?.ok) results[r.symbol] = r;
            return { results, pool: res.pool ?? prev.pool, error: null };
          });
        } catch (err) {
          if (signal.aborted) return;
          put((prev) => ({ ...prev, error: (err as Error).message }));
          pauseMs = RETRY_MS;
        }
        if (pauseMs) await wait(pauseMs);
      }
    })();
    return () => controller.abort();
  }, [members, scope, strategy, tf, round, focus]);

  return store.scope === scope ? store.data : NONE;
}
