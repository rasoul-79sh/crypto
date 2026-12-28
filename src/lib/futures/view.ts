import { choosePattern } from "./patterns";
import { liveState } from "./trade";
import type { FuturesResult, FuturesSignal, MtfView, PatternId, Zone } from "./types";

export interface Verdict {
  /** The signal to act on now; null = NO TRADE. */
  signal: FuturesSignal | null;
  /** The signal of the closed candles, even when price has left it since. */
  planned: FuturesSignal | null;
  note: string;
  agree: PatternId[];
}

const LEFT = {
  stopped: "قیمت از زمان این سیگنال از حد ضرر رد شده و سیگنال باطل است.",
  done: "قیمت به حد سود این سیگنال رسیده است؛ دیگر وارد نشو.",
  far: "سیگنال داده شد، ولی قیمت از نقطه ورود دور شده است؛ دنبال قیمت ندو.",
} as const;

/** What the closed candles said, corrected for where the price is right now. */
export function verdictOf(r: FuturesResult | undefined, enabled: readonly PatternId[], price: number): Verdict | null {
  if (!r?.ok) return null;
  const c = r.strategy === "patterns" ? choosePattern(r.rules, enabled) : { signal: r.rule.signal, note: r.rule.note, agree: [] };
  if (!c.signal) return { signal: null, planned: null, note: c.note, agree: [] };
  const state = liveState(c.signal, price);
  if (state !== "open") return { signal: null, planned: c.signal, note: LEFT[state], agree: c.agree };
  return { signal: c.signal, planned: c.signal, note: c.note, agree: c.agree };
}

const gap = (z: Zone, price: number) => (price < z.low ? z.low - price : price > z.high ? price - z.high : 0) / price;

/** Where the price is, relative to the nearest zones. */
export function placeOf(view: Pick<MtfView, "supports" | "resistances">, price: number): string {
  const s = view.supports[0];
  const r = view.resistances[0];
  if (!s && !r) return "ناحیه معتبری نیست";
  const ds = s ? gap(s, price) : Infinity;
  const dr = r ? gap(r, price) : Infinity;
  const [d, name] = ds <= dr ? [ds, "حمایت"] : [dr, "مقاومت"];
  return d === 0 ? `روی ${name}` : d < 0.01 ? `نزدیک ${name}` : s && r ? "بین حمایت و مقاومت" : s ? "بالای حمایت" : "زیر مقاومت";
}
