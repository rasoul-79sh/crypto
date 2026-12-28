import type { Candle } from "@/lib/types";
import type { FuturesSignal, RuleResult, Side, StrengthPart, TradeRecord } from "./types";

/** Assumed taker fee of one side. */
export const FEE = 0.0006;
/** Assumed worse fill of one market order. */
export const SLIPPAGE = 0.0005;
/** A trade that reached nothing by then is closed at the market. */
export const MAX_HOLD = 60;
/** A signal is offered for this many closed candles; after that the entry is gone. */
export const FRESH = 3;

export const signOf = (side: Side): 1 | -1 => (side === "long" ? 1 : -1);

export function strengthOf(parts: [name: string, share: number, max: number][]): { strength: number; parts: StrengthPart[] } {
  const list = parts.map(([name, share, max]) => ({ name, max, points: Math.round(Math.min(1, Math.max(0, share)) * max) }));
  return { parts: list, strength: list.reduce((s, p) => s + p.points, 0) };
}

/** Price is at a loss beyond the stop / past the target / too far from the entry / still fine. */
export function liveState(s: Pick<FuturesSignal, "side" | "stop" | "target" | "limit">, price: number): "stopped" | "done" | "far" | "open" {
  const d = signOf(s.side);
  if (!Number.isFinite(price)) return "open";
  if (d * (price - s.stop) <= 0) return "stopped";
  if (d * (price - s.target) >= 0) return "done";
  return d * (price - s.limit) > 0 ? "far" : "open";
}

export interface Trade {
  side: Side;
  signalIndex: number;
  exitIndex: number;
  exit: "target" | "stop" | "time" | "flip";
  /** Result after fees and slippage, in multiples of the planned risk. */
  r: number;
}

export interface Replay {
  trades: Trade[];
  /** The signal that has not ended yet. */
  open: { signal: FuturesSignal; index: number } | null;
}

/**
 * Walks through the candles one by one and asks `at(i)` for a signal. The live signal is simply
 * the trade still open at the end, so the page and the track record can never use different rules.
 * One position at a time: a repeated signal in the same direction is dropped, an opposite one
 * closes the position and turns it around.
 */
export async function replay(
  candles: Candle[],
  from: number,
  at: (i: number) => FuturesSignal | null,
  pause: () => Promise<void> = async () => {},
): Promise<Replay> {
  type Open = { signal: FuturesSignal; index: number; fill: number };
  const trades: Trade[] = [];
  const finish = ({ signal: s, index, fill }: Open, i: number, exit: Trade["exit"], price: number) => {
    const d = signOf(s.side);
    const out = exit === "target" ? price : price * (1 - d * SLIPPAGE); // the target is a resting order
    const r = (d * (out - fill) - FEE * (out + fill)) / Math.abs(s.entry - s.stop);
    trades.push({ side: s.side, signalIndex: index, exitIndex: i, exit, r });
  };

  /** Follows the position through candle i; null = it has ended. */
  const follow = (o: Open, i: number): Open | null => {
    const { signal: s, index } = o;
    const c = candles[i];
    const d = signOf(s.side);
    if (i === index + 1) {
      // Nobody enters when the next candle opens beyond the stop or the target.
      if (d * (c.open - s.stop) <= 0 || d * (c.open - s.target) >= 0) return null;
      o = { ...o, fill: c.open * (1 + d * SLIPPAGE) };
    }
    const worst = d > 0 ? c.low : c.high;
    const best = d > 0 ? c.high : c.low;
    // Stop first: inside one candle the order is unknown, so the bad case is assumed.
    if (d * (worst - s.stop) <= 0) finish(o, i, "stop", d > 0 ? Math.min(s.stop, c.open) : Math.max(s.stop, c.open));
    else if (d * (best - s.target) >= 0) finish(o, i, "target", s.target);
    else if (i - index >= MAX_HOLD) finish(o, i, "time", c.close);
    else return o;
    return null;
  };

  let open: Open | null = null;
  for (let i = from; i < candles.length; i++) {
    if (i % 25 === 0) await pause();
    if (open) open = follow(open, i);
    const next = at(i);
    if (!next || open?.signal.side === next.side) continue;
    if (open) finish(open, i, "flip", candles[i].close);
    open = { signal: next, index: i, fill: next.entry };
  }
  return { trades, open };
}

export function recordOf(trades: Trade[]): TradeRecord {
  return { trades: trades.length, wins: trades.filter((t) => t.r > 0).length, sumR: trades.reduce((s, t) => s + t.r, 0) };
}
export const addRecords = (a: TradeRecord, b: TradeRecord): TradeRecord => ({ trades: a.trades + b.trades, wins: a.wins + b.wins, sumR: a.sumR + b.sumR });

/** What a replay means for someone who looks now. */
export function toResult(r: Replay, last: number, none: string): RuleResult {
  const record = recordOf(r.trades);
  if (!r.open) return { signal: null, note: none, record };
  const age = last - r.open.index;
  if (age < FRESH) return { signal: r.open.signal, note: "", record };
  const s = r.open.signal;
  return {
    signal: null,
    note: `${s.title} ${age.toLocaleString("fa-IR")} کندل پیش داده شده و هنوز باز است؛ برای ورود دیر شده و سیگنال تکراری داده نمی‌شود.`,
    record,
  };
}
