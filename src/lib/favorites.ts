"use client";

import { useMemo, useSyncExternalStore } from "react";
import { createLocalStore } from "./local-store";
import { isMarketType, type MarketType } from "./types";

export interface Favorite {
  market: MarketType;
  symbol: string;
  base: string;
  name: string;
  addedAt: number;
}

const EMPTY: Favorite[] = [];

function validate(raw: unknown): Favorite[] {
  if (!Array.isArray(raw)) return EMPTY;
  return raw.filter(
    (f): f is Favorite =>
      !!f && typeof f === "object" && isMarketType(f.market) && typeof f.symbol === "string" && typeof f.base === "string",
  );
}

const store = createLocalStore<Favorite[]>("toobit-ta:favorites", EMPTY, validate);

export const favoriteKey = (market: MarketType, symbol: string) => `${market}:${symbol}`;

export function useFavorites(): Favorite[] {
  return useSyncExternalStore(store.subscribe, store.get, store.getServerSnapshot);
}

export function useFavoriteKeys(): Set<string> {
  const list = useFavorites();
  return useMemo(() => new Set(list.map((f) => favoriteKey(f.market, f.symbol))), [list]);
}

export function toggleFavorite(f: Omit<Favorite, "addedAt">) {
  store.set((prev) => {
    const k = favoriteKey(f.market, f.symbol);
    if (prev.some((p) => favoriteKey(p.market, p.symbol) === k)) {
      return prev.filter((p) => favoriteKey(p.market, p.symbol) !== k);
    }
    return [...prev, { ...f, addedAt: Date.now() }];
  });
}

export function removeFavorite(market: MarketType, symbol: string) {
  const k = favoriteKey(market, symbol);
  store.set((prev) => prev.filter((p) => favoriteKey(p.market, p.symbol) !== k));
}
