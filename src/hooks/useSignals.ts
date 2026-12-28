"use client";

import { useEffect, useRef, useState } from "react";
import { msUntilNextClose } from "@/lib/candles";
import { fetchJson } from "@/lib/fetch-json";
import type { SignalSummary } from "@/lib/signal/types";
import { TIMEFRAME_MS, type Timeframe } from "@/lib/types";
import { onWake } from "@/lib/wake";

const CHUNK = 5;
const RETRY_MS = 15_000;
const NONE: Record<string, SignalSummary> = {};

/**
 * Buy / wait / avoid for every coin of the spot list. Coins on screen come first, the others
 * follow in the background; everything is asked again after a candle close.
 */
export function useSignals(symbols: string[], visible: string[], timeframe: Timeframe) {
  const [store, setStore] = useState<{ timeframe: Timeframe; items: Record<string, SignalSummary> }>({ timeframe, items: NONE });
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
    const candle = () => Math.floor((Date.now() - 6_000) / TIMEFRAME_MS[timeframe]);
    let seen = candle();
    let timer: ReturnType<typeof setTimeout>;
    const check = () => {
      clearTimeout(timer);
      if (candle() !== seen) {
        seen = candle();
        setRound((r) => r + 1);
      }
      timer = setTimeout(check, msUntilNextClose(timeframe) + 6_500);
    };
    check();
    const off = onWake(check);
    return () => {
      off();
      clearTimeout(timer);
    };
  }, [timeframe]);

  useEffect(() => {
    if (!members) return;
    const id = `${timeframe}|${round}`;
    if (done.current.id !== id) done.current = { id, symbols: new Set() };
    const finished = done.current.symbols;
    const controller = new AbortController();
    const { signal } = controller;

    (async () => {
      while (!signal.aborted) {
        const { symbols: all, visible: onScreen } = order.current;
        const open = [...new Set([...onScreen, ...all])].filter((s) => !finished.has(s));
        if (open.length === 0) return;
        let failed = false;
        try {
          const chunk = open.slice(0, CHUNK);
          const { results } = await fetchJson<{ results: SignalSummary[] }>(`/api/signals?tf=${timeframe}&symbols=${encodeURIComponent(chunk.join(","))}`, signal);
          const retry = new Set(results.filter((r) => !r.ok && r.retryable).map((r) => r.symbol));
          for (const s of chunk) if (!retry.has(s)) finished.add(s);
          failed = retry.size > 0;
          setStore((prev) => {
            const items = prev.timeframe === timeframe ? { ...prev.items } : {};
            for (const r of results) if (r.ok || !items[r.symbol]?.ok) items[r.symbol] = r;
            return { timeframe, items };
          });
        } catch {
          failed = true;
        }
        if (failed && !signal.aborted) await new Promise((r) => setTimeout(r, RETRY_MS));
      }
    })();
    return () => controller.abort();
  }, [members, timeframe, round]);

  return store.timeframe === timeframe ? store.items : NONE;
}
