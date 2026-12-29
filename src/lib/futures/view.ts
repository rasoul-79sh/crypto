import { liveState } from "./trade";
import type { FuturesResult, FuturesSignal, WaitPlan } from "./types";

/** enter = buy or sell now, wait = the direction is right but the moment is not, no = stay out. */
export interface Verdict {
  action: "enter" | "wait" | "no";
  signal: FuturesSignal | null;
  /** Zone to wait for; null when there is no suitable one nearby. */
  wait: WaitPlan | null;
  note: string;
}

const LEFT = {
  stopped: "قیمت از حد ضرر آخرین سیگنال رد شده و آن سیگنال باطل است.",
  done: "قیمت به حد سود آخرین سیگنال رسیده است؛ دیگر وارد نشو.",
  far: "سیگنال داده شد، ولی قیمت از نقطه ورود دور شده است؛ دنبال قیمت ندو و منتظر برگشت بمان.",
} as const;

/** What the closed candles said, corrected for where the price is right now. */
export function verdictOf(r: FuturesResult | undefined, price: number): Verdict | null {
  if (!r?.ok) return null;
  if (!r.side) return { action: "no", signal: null, wait: null, note: r.note };
  const state = r.signal ? liveState(r.signal, price) : null;
  if (r.signal && state === "open") return { action: "enter", signal: r.signal, wait: null, note: "" };
  const d = r.side === "long" ? 1 : -1;
  // A zone the price has fallen through since the last closed candle is not worth waiting for.
  const gone = r.wait && Number.isFinite(price) && d * (price - r.wait.stop) <= 0;
  if (gone) return { action: "wait", signal: null, wait: null, note: "قیمت همین الان از ناحیه رد شد؛ تا بسته‌شدن کندل ۱۵ دقیقه بعدی صبر کن." };
  return { action: "wait", signal: null, wait: r.wait, note: state && state !== "open" ? LEFT[state] : r.note };
}

/** How far price still is from the zone, in percent; 0 = inside or beyond its first edge. */
export function distanceTo(w: Pick<WaitPlan, "side" | "zone">, price: number): number {
  const gap = w.side === "long" ? price - w.zone.high : w.zone.low - price;
  return Math.max(0, (gap / price) * 100);
}
