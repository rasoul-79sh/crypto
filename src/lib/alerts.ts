"use client";

import { useSyncExternalStore } from "react";
import { validateAlerts, type PriceAlert } from "./alerts-core";
import { createLocalStore } from "./local-store";

export * from "./alerts-core";

const EMPTY: PriceAlert[] = [];

/**
 * Alerts from the previous version were stored only in this browser.
 * They are kept read-only so the admin can move them to the shared list once
 * (see the alerts page), then cleared.
 */
const legacyStore = createLocalStore<PriceAlert[]>("toobit-ta:alerts", EMPTY, (raw) => {
  const list = validateAlerts(raw);
  return list.length ? list : EMPTY;
});

export function useLegacyAlerts(): PriceAlert[] {
  return useSyncExternalStore(legacyStore.subscribe, legacyStore.get, legacyStore.getServerSnapshot);
}

export function clearLegacyAlerts() {
  legacyStore.set(EMPTY);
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
