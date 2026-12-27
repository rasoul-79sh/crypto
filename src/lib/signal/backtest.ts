import type { Candle } from "@/lib/types";
import { TIMEFRAME_MS } from "@/lib/types";
import { evaluate, FEE, MAX_HOLD, timeMachine, trendAllows, trendOf, type History, type TradePlan } from "./engine";

export interface Trade {
  entryIndex: number;
  /** target = reached the target, stop = hit the stop, time = sold after MAX_HOLD candles. */
  exit: "target" | "stop" | "time";
  candles: number;
  /** Result after fees, in multiples of the planned risk. */
  r: number;
}

export interface BacktestStats {
  trades: number;
  wins: number;
  sumR: number;
  /** Median number of candles the winning trades needed. */
  medianHold: number | null;
}

/**
 * Follows one trade candle by candle: bought at the next open, stop checked before the target
 * when both fall in the same candle, fees on both sides. null = still running, or it was never
 * a sensible buy because the price opened beyond the stop or the target.
 */
export function followTrade(candles: Candle[], signalIndex: number, plan: TradePlan): Trade | null {
  const first = candles[signalIndex + 1];
  if (!first || first.open <= plan.stop || first.open >= plan.target) return null;
  const entry = first.open;
  const risk = plan.entry - plan.stop;
  const done = (exit: Trade["exit"], price: number, k: number): Trade => ({
    entryIndex: signalIndex + 1,
    exit,
    candles: k - signalIndex,
    r: (price * (1 - FEE) - entry * (1 + FEE)) / risk,
  });
  for (let k = signalIndex + 1; k < candles.length; k++) {
    const c = candles[k];
    if (c.low <= plan.stop) return done("stop", Math.min(plan.stop, c.open), k);
    if (c.high >= plan.target) return done("target", plan.target, k);
    if (k - signalIndex >= MAX_HOLD) return done("time", c.close, k);
  }
  return null;
}

/** Candles needed before the first decision. */
const WARMUP = 220;

/** Replays the entry rule over the past, one trade at a time. `pause` keeps the server responsive. */
export async function backtest(h: History, pause: () => Promise<void> = async () => {}): Promise<BacktestStats> {
  const machine = timeMachine(h);
  const step = TIMEFRAME_MS[h.timeframe];
  const trades: Trade[] = [];
  let work = 0;
  for (let i = WARMUP; i < h.closed.length - 1; i++) {
    if (++work % 15 === 0) await pause();
    // The trend filters are cheap and rule out most candles.
    const { higherTrend, btcTrend } = machine.trends(i);
    if (higherTrend === "down" || btcTrend === "down") continue;
    const trend = trendOf(h.closed.slice(0, i + 1), step);
    if (!trend || !trendAllows(trend, higherTrend, btcTrend)) continue;
    const { plan } = evaluate(machine.at(i));
    if (!plan) continue;
    const t = followTrade(h.closed, i, plan);
    if (!t) continue;
    trades.push(t);
    i += t.candles - 1; // no second trade while one is open
  }
  return summarize(trades);
}

export function summarize(trades: Trade[]): BacktestStats {
  const wins = trades.filter((t) => t.exit === "target");
  const holds = wins.map((t) => t.candles).sort((a, b) => a - b);
  return {
    trades: trades.length,
    wins: wins.length,
    sumR: trades.reduce((s, t) => s + t.r, 0),
    medianHold: holds.length ? holds[Math.floor(holds.length / 2)] : null,
  };
}

export interface Estimate {
  /** 0..1 chance of reaching the target before the stop. */
  chance: number;
  /** Chance needed just to break even after fees. */
  breakEven: number;
  /** Expected result per trade in multiples of the risk, after fees. */
  expectedR: number;
}

const PRIOR = 10;
const POOL_WEIGHT = 12;

/**
 * A coin has only a handful of past trades, so its raw win rate is mostly luck. It is pulled
 * towards the result of the same rule on large coins, which is itself pulled towards what
 * chance alone would give (break-even minus fees).
 */
export function estimate(coin: BacktestStats, pool: BacktestStats | null, plan: Pick<TradePlan, "entry" | "stop" | "target">): Estimate {
  const risk = plan.entry - plan.stop;
  const rr = (plan.target - plan.entry) / risk;
  const feeR = (FEE * (plan.entry + plan.target)) / risk;
  const luck = 1 / (1 + rr);
  const poolChance = ((pool?.wins ?? 0) + PRIOR * luck) / ((pool?.trades ?? 0) + PRIOR);
  const poolR = ((pool?.sumR ?? 0) - PRIOR * feeR) / ((pool?.trades ?? 0) + PRIOR);
  return {
    chance: (coin.wins + POOL_WEIGHT * poolChance) / (coin.trades + POOL_WEIGHT),
    breakEven: Math.min(0.99, (1 + feeR) / (1 + rr)),
    expectedR: (coin.sumR + POOL_WEIGHT * poolR) / (coin.trades + POOL_WEIGHT),
  };
}
