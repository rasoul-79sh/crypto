"use client";

import { useMemo, useSyncExternalStore } from "react";
import {
  ALERT_CATEGORY_IDS,
  DEFAULT_CATEGORIES,
  isCategoryId,
  proximityOf,
  type AlertCategory,
  type AlertCategoryId,
  type AlertsResponse,
  type PriceAlert,
  type Proximity,
} from "./alerts-core";
import { createLocalStore } from "./local-store";
import type { ApiError, MarketType } from "./types";

/**
 * Browser side of the group's SHARED alerts.
 * - Polls /api/alerts every few seconds while anything on the page uses it,
 *   so an alert set by the admin shows up for everyone within seconds.
 * - Keeps the latest live price of every alerted coin (fed by AlertWatcher),
 *   so the header, the bells and the alerts page share one price stream.
 */

const POLL_MS = 5_000;
/** Slower while the tab is in the background, but never off: new alerts must still be able to ring there. */
const HIDDEN_POLL_MS = 30_000;

export interface SharedAlertsState {
  loaded: boolean;
  error: string | null;
  version: number;
  categories: AlertCategory[];
  alerts: PriceAlert[];
  hourlyMoves: Record<string, number | null>;
}

const INITIAL: SharedAlertsState = {
  loaded: false,
  error: null,
  version: 0,
  categories: DEFAULT_CATEGORIES,
  alerts: [],
  hourlyMoves: {},
};

let state: SharedAlertsState = INITIAL;
const listeners = new Set<() => void>();
let pollTimer: ReturnType<typeof setInterval> | null = null;
let inflight: Promise<void> | null = null;

const emit = () => listeners.forEach((l) => l());
const setState = (patch: Partial<SharedAlertsState>) => {
  state = { ...state, ...patch };
  emit();
};

function headers(json = false): HeadersInit {
  return json ? { "Content-Type": "application/json" } : {};
}

async function request<T>(url: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { cache: "no-store", ...init });
  } catch {
    throw new Error("ارتباط با سرور برنامه برقرار نشد.");
  }
  const body = (await res.json().catch(() => null)) as T | ApiError | null;
  if (!res.ok) {
    throw new Error(body && typeof body === "object" && "error" in body ? body.error : `HTTP ${res.status}`);
  }
  return body as T;
}

/** Bumped whenever this tab changes something; answers to requests sent before that are dropped. */
let changeSeq = 0;
let lastFetchAt = 0;

async function fetchAlerts(fresh = false): Promise<void> {
  lastFetchAt = Date.now();
  const seq = changeSeq;
  try {
    const r = await request<AlertsResponse>(`/api/alerts?v=${fresh ? Number.MAX_SAFE_INTEGER : state.version}`, { headers: headers() });
    // An answer that left the server before our own change, or an older one than we already show,
    // must never replace newer data (that made fresh alerts vanish or deleted ones come back).
    if (seq !== changeSeq && r.version <= state.version) return;
    const same = r.version === state.version && state.loaded;
    const movesChanged = JSON.stringify(r.hourlyMoves) !== JSON.stringify(state.hourlyMoves);
    if (!same || state.error) {
      setState({
        loaded: true,
        error: null,
        version: r.version,
        categories: r.categories,
        alerts: r.alerts,
        hourlyMoves: r.hourlyMoves,
      });
    } else if (movesChanged) {
      setState({ hourlyMoves: r.hourlyMoves });
    }
  } catch (err) {
    setState({ loaded: true, error: (err as Error).message });
  }
}

/**
 * Background refresh (polling, focus). Several callers share one request.
 * Pass `fresh` after a change so the request is sent after the change, not reused from before it.
 */
export function refreshAlerts(fresh = false): Promise<void> {
  if (fresh) {
    const p: Promise<void> = fetchAlerts(true).finally(() => {
      // Must compare with the stored promise itself, otherwise `inflight` is never
      // cleared and this tab stops polling after its first change.
      if (inflight === p) inflight = null;
    });
    inflight = p;
    return p;
  }
  if (inflight) return inflight;
  const p: Promise<void> = fetchAlerts().finally(() => {
    if (inflight === p) inflight = null;
  });
  inflight = p;
  return p;
}

/* ---------- other tabs of this browser hear about changes at once ---------- */

let channel: BroadcastChannel | null = null;

function getChannel(): BroadcastChannel | null {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") return null;
  if (!channel) {
    channel = new BroadcastChannel("toobit-ta:shared-alerts");
    channel.onmessage = () => void refreshAlerts(true);
  }
  return channel;
}

/** After this tab changed something: reload the list here and tell the other tabs to reload too. */
async function afterChange() {
  changeSeq++;
  await refreshAlerts(true);
  try {
    getChannel()?.postMessage("changed");
  } catch {
    // Channel closed: the other tabs still catch up on their next poll.
  }
}

const onFocus = () => void refreshAlerts();

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1 && typeof window !== "undefined") {
    getChannel();
    void refreshAlerts();
    pollTimer = setInterval(() => {
      if (document.visibilityState === "visible" || Date.now() - lastFetchAt >= HIDDEN_POLL_MS) void refreshAlerts();
    }, POLL_MS);
    window.addEventListener("focus", onFocus);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
      window.removeEventListener("focus", onFocus);
    }
  };
}

export function useSharedAlerts(): SharedAlertsState {
  return useSyncExternalStore(subscribe, () => state, () => INITIAL);
}

/** Subscribe outside React rendering (callbacks may set component state). Also keeps polling alive. */
export function subscribeSharedAlerts(listener: () => void) {
  return subscribe(listener);
}

export function getSharedAlerts(): SharedAlertsState {
  return state;
}

/* ---------- actions (any group member) ---------- */

export async function createAlert(input: {
  market: MarketType;
  symbol: string;
  target: number;
  category: AlertCategoryId;
  note?: string;
  currentPrice: number;
}) {
  const alert = await request<PriceAlert>("/api/alerts", { method: "POST", headers: headers(true), body: JSON.stringify(input) });
  // Show it right away, even before the list is reloaded.
  if (!state.alerts.some((a) => a.id === alert.id)) setState({ alerts: [...state.alerts, alert] });
  await afterChange();
  return alert;
}

export async function deleteAlert(id: string) {
  changeSeq++;
  setState({ alerts: state.alerts.filter((a) => a.id !== id) }); // optimistic
  try {
    await request(`/api/alerts/${encodeURIComponent(id)}`, { method: "DELETE", headers: headers() });
  } catch {
    // Already deleted by someone else, or the server was unreachable: the reload below shows the truth.
  } finally {
    await afterChange();
  }
}

export async function updateAlert(id: string, patch: { category?: AlertCategoryId; note?: string }) {
  await request(`/api/alerts/${encodeURIComponent(id)}`, { method: "PATCH", headers: headers(true), body: JSON.stringify(patch) });
  await afterChange();
}

export async function clearTriggered() {
  await request("/api/alerts?scope=triggered", { method: "DELETE", headers: headers() });
  await afterChange();
}

export async function renameCategory(id: AlertCategoryId, name: string) {
  await request("/api/alerts/categories", { method: "PUT", headers: headers(true), body: JSON.stringify({ id, name }) });
  await afterChange();
}

/** Reported by any open browser when it sees the live price cross the target. */
export async function reportTriggered(id: string, price: number) {
  setState({
    alerts: state.alerts.map((a) => (a.id === id && a.triggeredAt == null ? { ...a, triggeredAt: Date.now(), triggeredPrice: price } : a)),
  });
  try {
    await request(`/api/alerts/${encodeURIComponent(id)}/trigger`, {
      method: "POST",
      headers: headers(true),
      body: JSON.stringify({ price }),
    });
  } catch {
    // Another browser may have reported it first, or the server disagreed; the next poll settles it.
  }
  void afterChange();
}

/* ---------- which categories this viewer follows (sound + notification) ---------- */

const ALL: AlertCategoryId[] = [...ALERT_CATEGORY_IDS];
const watchStore = createLocalStore<AlertCategoryId[]>("toobit-ta:watch-categories", ALL, (raw) => {
  if (!Array.isArray(raw)) return ALL;
  return raw.filter(isCategoryId);
});

export function useWatchedCategories(): AlertCategoryId[] {
  return useSyncExternalStore(watchStore.subscribe, watchStore.get, watchStore.getServerSnapshot);
}

export function getWatchedCategories(): AlertCategoryId[] {
  return watchStore.get();
}

export function toggleWatchedCategory(id: AlertCategoryId) {
  watchStore.set((prev) => (prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id]));
}

/* ---------- alerts already announced in this browser (no double sound) ---------- */

const notifiedStore = createLocalStore<string[]>("toobit-ta:notified-alerts", [], (raw) =>
  Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string").slice(-300) : [],
);

export function wasNotified(id: string) {
  return notifiedStore.get().includes(id);
}

export function markNotified(id: string) {
  if (wasNotified(id)) return;
  notifiedStore.set((prev) => [...prev, id].slice(-300));
}

/* ---------- shared live prices of alerted coins ---------- */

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

export function useCategoryName(): (id: AlertCategoryId) => string {
  const { categories } = useSharedAlerts();
  return useMemo(() => {
    const map = new Map(categories.map((c) => [c.id, c.name]));
    return (id: AlertCategoryId) => map.get(id) ?? id;
  }, [categories]);
}
