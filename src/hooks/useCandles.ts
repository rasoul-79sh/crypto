"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useStreamStatus } from "@/hooks/useStreamStatus";
import { fetchJson } from "@/lib/fetch-json";
import { isValidCandle } from "@/lib/candles";
import { getToobitStream, type RawKlinePush } from "@/lib/toobit/stream";
import { TIMEFRAME_MS, type Candle, type KlinesResponse, type MarketType, type Timeframe } from "@/lib/types";

interface InternalState extends CandleState {
  /** market|symbol|timeframe the data belongs to. */
  dataKey: string;
  /** dataKey + reload counter of the last finished request. */
  requestKey: string;
}

export interface CandleState {
  /** Closed candles — the only input to the analysis. */
  closed: Candle[];
  /** Live forming candle, updated from the WebSocket. */
  forming: Candle | null;
  /** Increments every time a candle closes (or history is reloaded). */
  closedVersion: number;
  loading: boolean;
  error: string | null;
  lastUpdate: number | null;
}

/** History (1000) plus the candles that close while the page stays open. */
const MAX_CLOSED = 1500;
const POLL_OFFLINE_MS = 15_000;

const initial: InternalState = {
  closed: [],
  forming: null,
  closedVersion: 0,
  loading: true,
  error: null,
  lastUpdate: null,
  dataKey: "",
  requestKey: "",
};

function parsePush(p: RawKlinePush, multiplier: number): Candle | null {
  const c: Candle = {
    time: Number(p.t),
    open: Number(p.o),
    high: Number(p.h),
    low: Number(p.l),
    close: Number(p.c),
    volume: Number(p.v) * multiplier,
  };
  return isValidCandle(c) ? c : null;
}

/**
 * History from our REST proxy + live updates from the Toobit kline stream.
 * When the stream reports a candle with a newer open time, the previous
 * forming candle is moved to `closed` and `closedVersion` increments, which
 * triggers re-analysis. Any gap (e.g. after a reconnect) reloads history.
 */
export function useCandles(
  market: MarketType,
  symbol: string,
  timeframe: Timeframe,
  multiplier: number,
): CandleState & { reload: () => void } {
  const [state, setState] = useState<InternalState>(initial);
  const dataKey = `${market}|${symbol}|${timeframe}`;
  const [reloadTick, setReloadTick] = useState(0);
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);
  const reload = useCallback(() => setReloadTick((t) => t + 1), []);

  // Load history.
  useEffect(() => {
    const controller = new AbortController();
    const dk = `${market}|${symbol}|${timeframe}`;
    const rk = `${dk}|${reloadTick}`;
    fetchJson<KlinesResponse>(
      `/api/klines?market=${market}&symbol=${encodeURIComponent(symbol)}&tf=${timeframe}`,
      controller.signal,
    )
      .then((res) => {
        setState((s) => ({
          closed: res.closed,
          forming: res.forming,
          closedVersion: s.closedVersion + 1,
          loading: false,
          error: null,
          lastUpdate: res.fetchedAt,
          dataKey: dk,
          requestKey: rk,
        }));
      })
      .catch((err) => {
        if (err instanceof DOMException) return;
        setState((s) => ({
          ...s,
          ...(s.dataKey === dk ? {} : { closed: [], forming: null }),
          dataKey: dk,
          requestKey: rk,
          loading: false,
          error: (err as Error).message,
        }));
      });
    return () => controller.abort();
  }, [market, symbol, timeframe, reloadTick]);

  // No live connection (some networks block it): keep the chart moving through our own server.
  const offline = useStreamStatus() === "reconnecting";
  useEffect(() => {
    if (!offline) return;
    const id = setInterval(() => {
      if (document.visibilityState === "visible") setReloadTick((t) => t + 1);
    }, POLL_OFFLINE_MS);
    return () => clearInterval(id);
  }, [offline]);

  // Live updates.
  useEffect(() => {
    const stream = getToobitStream();
    const step = TIMEFRAME_MS[timeframe];

    const unsub = stream.subscribe(`kline_${timeframe}`, symbol, (msg) => {
      if (msg.params?.klineType && msg.params.klineType !== timeframe) return;
      const pushes = (msg.data as RawKlinePush[])
        .map((p) => parsePush(p, multiplier))
        .filter((c): c is Candle => c !== null)
        .sort((a, b) => a.time - b.time);
      if (pushes.length === 0) return;

      const s = stateRef.current;
      if (s.dataKey !== `${market}|${symbol}|${timeframe}`) return; // history for this key not loaded yet
      if (s.closed.length === 0 && !s.forming) return;
      let closed = s.closed;
      let forming = s.forming;
      let closedChanged = false;
      let gap = false;
      for (const c of pushes) {
        const ref = forming ?? closed[closed.length - 1];
        if (c.time === forming?.time) {
          forming = c;
        } else if (c.time > ref.time) {
          if (c.time - ref.time > step) gap = true; // missed candles
          if (forming) {
            closed = [...closed, forming];
            closedChanged = true;
          }
          forming = c;
        } else {
          // Correction for an already-closed candle (e.g. initial snapshot).
          const idx = closed.findIndex((x) => x.time === c.time);
          if (idx !== -1 && closed[idx].close !== c.close) {
            closed = closed.slice();
            closed[idx] = c;
            closedChanged = true;
          }
        }
      }
      const next: InternalState = {
        ...s,
        closed: closed.length > MAX_CLOSED ? closed.slice(-MAX_CLOSED) : closed,
        forming,
        closedVersion: closedChanged ? s.closedVersion + 1 : s.closedVersion,
        lastUpdate: Date.now(),
      };
      stateRef.current = next;
      setState(next);
      if (gap) setReloadTick((t) => t + 1);
    });

    // Reload history after a reconnect so no candles are missed.
    let wasOpen = stream.getStatus() === "open";
    const offStatus = stream.onStatus((st) => {
      if (st === "open" && !wasOpen && stateRef.current.closed.length > 0) {
        setReloadTick((t) => t + 1);
      }
      wasOpen = st === "open";
    });

    return () => {
      unsub();
      offStatus();
    };
  }, [market, symbol, timeframe, multiplier]);

  const requestKey = `${dataKey}|${reloadTick}`;
  if (state.dataKey !== dataKey) {
    // Never show candles of another symbol/timeframe while the new ones load.
    return { ...initial, closedVersion: state.closedVersion, reload };
  }
  const { closed, forming, closedVersion, error, lastUpdate } = state;
  return {
    closed,
    forming,
    closedVersion,
    error: state.requestKey === requestKey ? error : null,
    loading: state.requestKey !== requestKey,
    lastUpdate,
    reload,
  };
}
