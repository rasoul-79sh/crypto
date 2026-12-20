"use client";

import { useSyncExternalStore } from "react";
import { directionFor, validateAlerts, type PriceAlert } from "./alerts-core";
import { createLocalStore } from "./local-store";
import type { MarketType } from "./types";

export * from "./alerts-core";

const EMPTY: PriceAlert[] = [];
const store = createLocalStore<PriceAlert[]>("toobit-ta:alerts", EMPTY, (raw) => {
  const list = validateAlerts(raw);
  return list.length ? list : EMPTY;
});

export function useAlerts(): PriceAlert[] {
  return useSyncExternalStore(store.subscribe, store.get, store.getServerSnapshot);
}

export function getAlerts(): PriceAlert[] {
  return store.get();
}

export function subscribeAlerts(listener: () => void) {
  return store.subscribe(listener);
}

export function addAlert(input: { market: MarketType; symbol: string; base: string; target: number; currentPrice: number }) {
  const alert: PriceAlert = {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    market: input.market,
    symbol: input.symbol,
    base: input.base,
    target: input.target,
    direction: directionFor(input.target, input.currentPrice),
    createdPrice: input.currentPrice,
    createdAt: Date.now(),
    triggeredAt: null,
    triggeredPrice: null,
  };
  store.set((prev) => [...prev, alert]);
  return alert;
}

export function removeAlert(id: string) {
  store.set((prev) => prev.filter((a) => a.id !== id));
}

export function clearTriggeredAlerts() {
  store.set((prev) => prev.filter((a) => a.triggeredAt == null));
}

export function markTriggered(id: string, price: number) {
  store.set((prev) => prev.map((a) => (a.id === id && a.triggeredAt == null ? { ...a, triggeredAt: Date.now(), triggeredPrice: price } : a)));
}

// ---------------------------------------------------------------------------
// Notification + sound

let audioCtx: AudioContext | null = null;

/**
 * Browsers only allow sound after a user gesture. Call this from a click
 * (e.g. when the alert is created) so later alarms can play.
 */
export function unlockAudio() {
  if (typeof window === "undefined") return;
  try {
    audioCtx ??= new AudioContext();
    if (audioCtx.state === "suspended") void audioCtx.resume();
  } catch {
    // No Web Audio support.
  }
}

/** Three short rising beeps, generated with Web Audio (no sound file needed). */
export function playAlarm() {
  try {
    audioCtx ??= new AudioContext();
    const ctx = audioCtx;
    if (ctx.state === "suspended") void ctx.resume();
    const start = ctx.currentTime + 0.05;
    [880, 1175, 1568].forEach((freq, i) => {
      for (let rep = 0; rep < 2; rep++) {
        const t = start + rep * 0.7 + i * 0.16;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.exponentialRampToValueAtTime(0.35, t + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
        osc.connect(gain).connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.15);
      }
    });
  } catch {
    // No Web Audio support.
  }
}

export async function requestNotificationPermission(): Promise<NotificationPermission | "unsupported"> {
  if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
  if (Notification.permission !== "default") return Notification.permission;
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export function showSystemNotification(title: string, body: string, url: string) {
  if (typeof window === "undefined" || !("Notification" in window) || Notification.permission !== "granted") return;
  try {
    const n = new Notification(title, { body, tag: url, requireInteraction: true });
    n.onclick = () => {
      window.focus();
      window.location.href = url;
      n.close();
    };
  } catch {
    // Some mobile browsers only allow notifications from a service worker.
  }
}
