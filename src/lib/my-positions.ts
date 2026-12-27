"use client";

import { useSyncExternalStore } from "react";
import { createLocalStore } from "./local-store";
import { validatePositions, type Position } from "./signal/positions";

/** Each person's OWN buys: saved only in this browser, like the price alerts. */
const EMPTY: Position[] = [];
const store = createLocalStore<Position[]>("toobit-ta:positions", EMPTY, (raw) => {
  const list = validatePositions(raw);
  return list.length ? list : EMPTY;
});

export function usePositions(): Position[] {
  return useSyncExternalStore(store.subscribe, store.get, store.getServerSnapshot);
}

function change(fn: (list: Position[]) => Position[]) {
  store.refresh();
  store.set(fn);
}

export function addPosition(p: Omit<Position, "id" | "boughtAt" | "soldAt" | "soldPrice">) {
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  change((list) => [...list, { ...p, id, boughtAt: Date.now(), soldAt: null, soldPrice: null }]);
}

export function sellPosition(id: string, price: number) {
  change((list) => list.map((p) => (p.id === id ? { ...p, soldAt: Date.now(), soldPrice: price } : p)));
}

export function deletePosition(id: string) {
  change((list) => list.filter((p) => p.id !== id));
}
