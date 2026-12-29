"use client";

import { useEffect, useRef, useState } from "react";
import { msUntilNextClose } from "@/lib/candles";
import { fetchJson } from "@/lib/fetch-json";
import type { BacktestComparison, FuturesResponse, FuturesResult } from "@/lib/futures/types";
import { TIMEFRAME_MS } from "@/lib/types";
import { onWake } from "@/lib/wake";

const CHUNK = 10;
const RETRY_MS = 15_000;
const BACKTEST_POLL_MS = 5_000;
/** Entries are decided on this timeframe, so its closes set the rhythm. */
const TF = "15m";

export interface FuturesSignals {
  results: Record<string, FuturesResult>;
  backtest: BacktestComparison | null;
  error: string | null;
}
const NONE: FuturesSignals = { results: {}, backtest: null, error: null };

/**
 * Futures signals. Coins on screen come first, the rest follow; everything is asked again after
 * each 15m close. `focus` = a coin page, served before bulk work.
 */
export function useFuturesSignals(symbols: string[], visible: string[], focus = false): FuturesSignals {
  const [store, setStore] = useState<FuturesSignals>(NONE);
  const [round, setRound] = useState(0);
  const order = useRef({ symbols, visible });
  useEffect(() => {
    order.current = { symbols, visible };
  });
  /** Which coins are in the list, whatever their order. */
  const members = [...symbols].sort().join(",");
  const done = useRef({ round: -1, symbols: new Set<string>() });

  // A new round after each candle close, also when a phone slept through it.
  useEffect(() => {
    const candle = () => Math.floor((Date.now() - 6_000) / TIMEFRAME_MS[TF]);
    let seen = candle();
    let timer: ReturnType<typeof setTimeout>;
    const check = () => {
      clearTimeout(timer);
      if (candle() !== seen) {
        seen = candle();
        setRound((r) => r + 1);
      }
      timer = setTimeout(check, msUntilNextClose(TF) + 6_500);
    };
    check();
    const off = onWake(check);
    return () => {
      off();
      clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (!members) return;
    if (done.current.round !== round) done.current = { round, symbols: new Set() };
    const finished = done.current.symbols;
    const controller = new AbortController();
    const { signal } = controller;
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

    (async () => {
      let tested = false;
      while (!signal.aborted) {
        const { symbols: all, visible: onScreen } = order.current;
        const open = [...new Set([...onScreen, ...all])].filter((s) => !finished.has(s));
        if (open.length === 0 && tested) return;
        // Without open coins this only asks whether the backtest is ready.
        const chunk = open.slice(0, CHUNK);
        let pauseMs = open.length === 0 ? BACKTEST_POLL_MS : 0;
        try {
          const url = `/api/futures-signals?symbols=${encodeURIComponent(chunk.join(","))}${focus ? "&focus=1" : ""}`;
          const res = await fetchJson<FuturesResponse>(url, signal);
          if (signal.aborted) return;
          tested = res.backtest !== null;
          const retry = new Set(res.results.filter((r) => !r.ok && r.retryable).map((r) => r.symbol));
          for (const s of chunk) if (!retry.has(s)) finished.add(s);
          if (retry.size > 0) pauseMs = RETRY_MS;
          setStore((prev) => {
            const results = { ...prev.results };
            for (const r of res.results) if (r.ok || !results[r.symbol]?.ok) results[r.symbol] = r;
            return { results, backtest: res.backtest ?? prev.backtest, error: null };
          });
        } catch (err) {
          if (signal.aborted) return;
          setStore((prev) => ({ ...prev, error: (err as Error).message }));
          pauseMs = RETRY_MS;
        }
        if (pauseMs) await wait(pauseMs);
      }
    })();
    return () => controller.abort();
  }, [members, round, focus]);

  return store;
}
