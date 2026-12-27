import { FEE, MAX_HOLD, MIN_RR, type SetupId } from "./engine";
import type { SpotSignal, Verdict } from "./types";
import { isTimeframe, TIMEFRAME_MS, type Candle, type Timeframe } from "@/lib/types";

/** A spot buy the user wrote down. Nothing is ordered on the exchange. */
export interface Position {
  id: string;
  symbol: string;
  base: string;
  /** Money spent, in USDT. */
  amount: number;
  price: number;
  boughtAt: number;
  timeframe: Timeframe;
  stop: number;
  target: number;
  setup: SetupId | null;
  soldAt: number | null;
  soldPrice: number | null;
}

const pos = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v > 0;

export function validatePositions(raw: unknown): Position[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (p): p is Position =>
      !!p &&
      typeof p === "object" &&
      typeof p.id === "string" &&
      typeof p.symbol === "string" &&
      typeof p.base === "string" &&
      isTimeframe(p.timeframe) &&
      [p.amount, p.price, p.boughtAt, p.stop, p.target].every(pos) &&
      (p.soldAt === null || pos(p.soldAt)) &&
      (p.soldPrice === null || pos(p.soldPrice)),
  );
}

export interface Pnl {
  value: number;
  profit: number;
  percent: number;
}

/** Result if everything were sold at `price`: the buy fee is taken from the coins, the sell fee from the money. */
export function pnlOf(p: Pick<Position, "amount" | "price">, price: number): Pnl {
  const value = (p.amount / p.price) * (1 - FEE) * price * (1 - FEE);
  return { value, profit: value - p.amount, percent: (value / p.amount - 1) * 100 };
}

export type Action = "sell" | "careful" | "hold";
export interface Advice {
  action: Action;
  title: string;
  reason: string;
}

export const deadlineOf = (p: Pick<Position, "boughtAt" | "timeframe">) => p.boughtAt + MAX_HOLD * TIMEFRAME_MS[p.timeframe];

/**
 * Hold or sell? First the plan that was fixed at the buy (stop, target, time), then what has
 * changed in the market. `signal` must belong to the timeframe of the position, or be null.
 */
export function advise(p: Position, price: number, signal: SpotSignal | null, candles: Candle[], now = Date.now()): Advice {
  if (price <= p.stop) return { action: "sell", title: "بیا بیرون", reason: "قیمت به حد ضرر رسیده است. دلیل خرید دیگر برقرار نیست و ماندن می‌تواند ضرر را بزرگ‌تر کند." };
  if (price >= p.target) {
    return signal?.trend === "up"
      ? { action: "sell", title: "سودت را بگیر", reason: "قیمت به هدف رسید. روند هنوز صعودی است؛ اگر می‌خواهی بخشی را نگه داری، حد ضررِ باقی‌مانده را حداقل روی قیمت خرید بگذار." }
      : { action: "sell", title: "سودت را بگیر", reason: "قیمت به هدف رسید و روند هم دیگر صعودی نیست." };
  }
  // Candles that opened after the buy, in case the site was closed when a level was touched.
  const since = candles.filter((c) => c.time >= p.boughtAt);
  if (since.some((c) => c.low <= p.stop)) return { action: "sell", title: "بیا بیرون", reason: "بعد از خریدت قیمت یک بار به حد ضرر خورده است؛ طبق برنامه باید همان موقع خارج می‌شدی." };
  if (since.some((c) => c.high >= p.target)) return { action: "careful", title: "هدف یک بار لمس شد", reason: "قیمت بعد از خریدت به هدف رسید و برگشت. فروش بخشی از آن یا آوردن حد ضرر روی قیمت خرید را در نظر بگیر." };
  if (signal?.trend === "down") return { action: "sell", title: "بیا بیرون", reason: "روند این تایم‌فریم نزولی شده است و در اسپات فقط از بالا رفتن قیمت سود می‌کنی." };
  if (now >= deadlineOf(p)) return { action: "sell", title: "زمانش تمام شد", reason: `بعد از ${MAX_HOLD} کندل نه به هدف رسید نه به حد ضرر. حرکتی که منتظرش بودی اتفاق نیفتاد.` };
  if (signal?.higherTrend === "down" || signal?.btcTrend === "down") {
    return { action: "careful", title: "نگه دار، ولی با احتیاط", reason: `${signal.higherTrend === "down" ? "روند بزرگ‌تر این ارز" : "روند بیت‌کوین"} نزولی شده است. به حد ضرر پایبند باش و خرید تازه نزن.` };
  }
  if (signal?.bearishCandle && price > p.price) return { action: "careful", title: "نگه دار، ولی با احتیاط", reason: `${signal.bearishCandle} دیده شده است. اگر سودت برایت مهم است، بخشی را بفروش یا حد ضرر را بالا بیاور.` };
  return {
    action: "hold",
    title: "نگه دار",
    reason: signal ? "هنوز نه هدف خورده، نه حد ضرر، و روند هم برنگشته است." : "قیمت بین حد ضرر و هدف است.",
  };
}

/** The verdict of the closed candles, corrected for where the price is right now. */
export function liveVerdict(verdict: Verdict, plan: { stop: number; target: number } | null, price: number): Verdict {
  if (verdict !== "buy" || !plan) return verdict;
  if (price <= plan.stop) return "avoid";
  return price > maxEntry(plan) ? "wait" : "buy";
}

/** Highest price at which the plan still offers enough gain for its risk. */
export const maxEntry = (plan: { stop: number; target: number }) => (plan.target + MIN_RR * plan.stop) / (1 + MIN_RR);
