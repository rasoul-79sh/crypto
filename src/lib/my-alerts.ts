"use client";

import { useSyncExternalStore } from "react";
import { directionFor, proximityOf, validateAlerts, type PriceAlert, type Proximity } from "./alerts-core";
import { fetchJson } from "./fetch-json";
import { createLocalStore } from "./local-store";
import type { MarketType } from "./types";

/**
 * Each person's OWN price alerts. They are saved only in this browser
 * (localStorage) and never sent to the server, so nobody else can see them.
 */
const EMPTY: PriceAlert[] = [];
const store = createLocalStore<PriceAlert[]>("toobit-ta:alerts", EMPTY, (raw) => {
  const list = validateAlerts(raw);
  return list.length ? list : EMPTY;
});

export function useAlerts(): PriceAlert[] {
  return useSyncExternalStore(store.subscribe, store.get, store.getServerSnapshot);
}

export const getAlerts = () => store.get();
export const subscribeAlerts = store.subscribe;

function change(fn: (list: PriceAlert[]) => PriceAlert[]) {
  store.refresh();
  store.set(fn);
}

export function createAlert(input: {
  market: MarketType;
  symbol: string;
  base: string;
  target: number;
  note?: string;
  currentPrice: number;
}) {
  const alert: PriceAlert = {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    market: input.market,
    symbol: input.symbol,
    base: input.base,
    target: input.target,
    direction: directionFor(input.target, input.currentPrice),
    note: (input.note ?? "").trim().slice(0, 200),
    createdPrice: input.currentPrice,
    createdAt: Date.now(),
    triggeredAt: null,
    triggeredPrice: null,
  };
  change((list) => [...list, alert]);
}

export function deleteAlert(id: string) {
  change((list) => list.filter((a) => a.id !== id));
}

export function clearTriggered() {
  change((list) => list.filter((a) => a.triggeredAt == null));
}

/** Marks an alert as fired. Returns false when another tab already did, so only one tab rings. */
export function markTriggered(id: string, price: number): boolean {
  store.refresh();
  if (!store.get().some((a) => a.id === id && a.triggeredAt == null)) return false;
  store.set((list) => list.map((a) => (a.id === id ? { ...a, triggeredAt: Date.now(), triggeredPrice: price } : a)));
  return true;
}

/* ---------- typical hourly move of alerted coins (market data from our server) ---------- */

const NO_MOVES: Record<string, number | null> = {};
let hourlyMoves = NO_MOVES;
const moveListeners = new Set<() => void>();

export function useHourlyMoves(): Record<string, number | null> {
  return useSyncExternalStore(
    (l) => {
      moveListeners.add(l);
      return () => moveListeners.delete(l);
    },
    () => hourlyMoves,
    () => NO_MOVES,
  );
}

/** Keeps the hourly moves of these coins fresh. Returns a function that stops it. */
export function watchHourlyMoves(coins: { market: MarketType; symbol: string }[]): () => void {
  const items = coins.map((c) => priceKey(c.market, c.symbol)).join(",");
  let timer: ReturnType<typeof setTimeout>;
  let stopped = false;
  const load = async () => {
    let complete = false;
    try {
      const r = await fetchJson<Record<string, number | null>>(`/api/volatility?items=${encodeURIComponent(items)}`);
      complete = Object.values(r).every((v) => v != null);
      hourlyMoves = { ...hourlyMoves, ...r };
      moveListeners.forEach((l) => l());
    } catch {
      // Unknown for now: the distance is measured with a percent scale until the next try.
    }
    if (!stopped) timer = setTimeout(load, complete ? 10 * 60_000 : 10_000);
  };
  void load();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

/* ---------- live prices of coins with an alert ---------- */

export const priceKey = (market: MarketType, symbol: string) => `${market}:${symbol}`;

let prices: Record<string, number> = {};
let pricesPending: Record<string, number> = {};
let pricesTimer: ReturnType<typeof setTimeout> | null = null;
const priceListeners = new Set<() => void>();

/** Called by AlertWatcher on every live tick; consumers are re-rendered at most once a second. */
export function pushAlertPrice(market: MarketType, symbol: string, price: number) {
  pricesPending[priceKey(market, symbol)] = price;
  if (pricesTimer) return;
  pricesTimer = setTimeout(() => {
    pricesTimer = null;
    prices = { ...prices, ...pricesPending };
    pricesPending = {};
    priceListeners.forEach((l) => l());
  }, 1_000);
}

const subscribePrices = (l: () => void) => {
  priceListeners.add(l);
  return () => priceListeners.delete(l);
};
const EMPTY_PRICES: Record<string, number> = {};

export function useAlertPrices(): Record<string, number> {
  return useSyncExternalStore(subscribePrices, () => prices, () => EMPTY_PRICES);
}

/* ---------- convenience ---------- */

export function proximityFor(alert: PriceAlert, price: number | undefined, hourlyMoves: Record<string, number | null>): Proximity | null {
  if (price === undefined) return null;
  return proximityOf(alert, price, hourlyMoves[priceKey(alert.market, alert.symbol)]);
}
