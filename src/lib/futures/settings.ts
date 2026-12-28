"use client";

import { useSyncExternalStore } from "react";
import { createLocalStore } from "@/lib/local-store";
import { isStrategy, PATTERN_IDS, type PatternId, type StrategyId } from "./types";

/** Choices of this browser; other members of the group have their own. */
export interface FuturesSettings {
  strategy: StrategyId;
  /** Patterns of strategy 1 that may give a signal. */
  patterns: PatternId[];
  /** What the futures dashboard shows: signals, or the market table with trends and RSI. */
  view: "signals" | "market";
  /** Capital in USDT for the position size; 0 = not entered. */
  capital: number;
  /** Percent of the capital at risk per trade, at most 1. */
  risk: number;
}

const DEFAULTS: FuturesSettings = { strategy: "patterns", patterns: [...PATTERN_IDS], view: "signals", capital: 0, risk: 1 };

function validate(raw: unknown): FuturesSettings {
  if (!raw || typeof raw !== "object") return DEFAULTS;
  const r = raw as Partial<FuturesSettings>;
  return {
    strategy: isStrategy(r.strategy) ? r.strategy : DEFAULTS.strategy,
    patterns: Array.isArray(r.patterns) ? PATTERN_IDS.filter((id) => r.patterns!.includes(id)) : DEFAULTS.patterns,
    view: r.view === "market" ? "market" : "signals",
    capital: typeof r.capital === "number" && r.capital > 0 && Number.isFinite(r.capital) ? r.capital : 0,
    risk: typeof r.risk === "number" && r.risk > 0 && r.risk <= 1 ? r.risk : 1,
  };
}

const store = createLocalStore<FuturesSettings>("toobit-ta:futures", DEFAULTS, validate);

export const useFuturesSettings = () => useSyncExternalStore(store.subscribe, store.get, store.getServerSnapshot);
export const updateFutures = (patch: Partial<FuturesSettings>) => store.set((prev) => ({ ...prev, ...patch }));
