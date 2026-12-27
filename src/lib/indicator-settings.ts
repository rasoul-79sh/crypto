"use client";

import { useSyncExternalStore } from "react";
import type { SrSensitivity } from "@/lib/analysis/types";
import { createLocalStore } from "@/lib/local-store";

/** Chart indicators of this browser. Each one has its own switch and settings. */
export interface IndicatorSettings {
  rsi: { visible: boolean; period: number };
  ema200: { visible: boolean };
  levels: { visible: boolean; sensitivity: SrSensitivity; maxPerSide: number };
  reversals: { visible: boolean; side: "up" | "both" };
}

export const RSI_PERIOD = { min: 2, max: 100, default: 14 } as const;
export const LEVELS_PER_SIDE = { min: 1, max: 8, default: 4 } as const;
export const EMA_PERIOD = 200;

const DEFAULTS: IndicatorSettings = {
  rsi: { visible: true, period: RSI_PERIOD.default },
  ema200: { visible: true },
  levels: { visible: true, sensitivity: "medium", maxPerSide: LEVELS_PER_SIDE.default },
  reversals: { visible: true, side: "up" },
};

const bool = (v: unknown, fallback: boolean) => (typeof v === "boolean" ? v : fallback);
const int = (v: unknown, r: { min: number; max: number; default: number }) =>
  typeof v === "number" && Number.isInteger(v) && v >= r.min && v <= r.max ? v : r.default;

function validate(raw: unknown): IndicatorSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as {
    rsi?: Record<string, unknown>;
    ema200?: Record<string, unknown>;
    levels?: Record<string, unknown>;
    reversals?: Record<string, unknown>;
  };
  const s = r.levels?.sensitivity;
  return {
    rsi: { visible: bool(r.rsi?.visible, true), period: int(r.rsi?.period, RSI_PERIOD) },
    ema200: { visible: bool(r.ema200?.visible, true) },
    levels: {
      visible: bool(r.levels?.visible, true),
      sensitivity: s === "low" || s === "high" ? s : "medium",
      maxPerSide: int(r.levels?.maxPerSide, LEVELS_PER_SIDE),
    },
    reversals: { visible: bool(r.reversals?.visible, true), side: r.reversals?.side === "both" ? "both" : "up" },
  };
}

const store = createLocalStore<IndicatorSettings>("toobit-indicators", DEFAULTS, validate);

export function useIndicatorSettings(): IndicatorSettings {
  return useSyncExternalStore(store.subscribe, store.get, store.getServerSnapshot);
}

export function updateIndicator<K extends keyof IndicatorSettings>(id: K, patch: Partial<IndicatorSettings[K]>) {
  store.set((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }));
}
