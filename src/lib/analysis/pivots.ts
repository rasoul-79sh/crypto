import type { Candle, Timeframe } from "@/lib/types";
import type { HigherTimeframe } from "./types";

const DAY = 86_400_000;

type Period = "day" | "week" | "month";

/** Which completed period the classic pivots of a chart come from. */
const PIVOT_PERIOD: Record<Timeframe, Period> = { "15m": "day", "1h": "week", "4h": "month", "1d": "month" };

/** Start (UTC ms) of the period containing `t`. Weeks start on Monday, like on exchanges. */
export function periodStart(t: number, period: Period): number {
  if (period === "day") return Math.floor(t / DAY) * DAY;
  if (period === "week") return Math.floor((t - 4 * DAY) / (7 * DAY)) * 7 * DAY + 4 * DAY; // 1970-01-05 was a Monday
  const d = new Date(t);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
}

/** Groups candles by period. The first group is dropped when its beginning is missing. */
function groupBy(candles: Candle[], period: Period): Candle[] {
  const out: Candle[] = [];
  for (const c of candles) {
    const start = periodStart(c.time, period);
    const g = out[out.length - 1];
    if (g && g.time === start) {
      g.high = Math.max(g.high, c.high);
      g.low = Math.min(g.low, c.low);
      g.close = c.close;
      g.volume += c.volume;
    } else {
      out.push({ ...c, time: start });
    }
  }
  if (candles.length > 0 && out[0].time !== candles[0].time) out.shift();
  return out;
}

export interface PivotLevel {
  label: "P" | "R1" | "S1" | "R2" | "S2";
  price: number;
}

/** Classic floor pivots of the last COMPLETED day / week / month; empty when it is not fully loaded. */
export function classicPivots(candles: Candle[], timeframe: Timeframe): PivotLevel[] {
  const groups = groupBy(candles, PIVOT_PERIOD[timeframe]);
  const prev = groups[groups.length - 2];
  if (!prev) return [];
  const { high, low, close } = prev;
  const p = (high + low + close) / 3;
  const levels: PivotLevel[] = [
    { label: "P", price: p },
    { label: "R1", price: 2 * p - low },
    { label: "S1", price: 2 * p - high },
    { label: "R2", price: p + (high - low) },
    { label: "S2", price: p - (high - low) },
  ];
  return levels.filter((l) => l.price > 0);
}

/** Weekly candles from daily ones; the running week is left out because it is not closed. */
export function weeklyFromDaily(daily: Candle[]): Candle[] {
  const weeks = groupBy(daily, "week");
  const last = daily[daily.length - 1];
  const lastWeek = weeks[weeks.length - 1];
  if (last && lastWeek && last.time !== lastWeek.time + 6 * DAY) weeks.pop();
  return weeks;
}

/** Higher timeframes that have to be downloaded for each chart timeframe. */
export const HIGHER_TIMEFRAMES: Record<Timeframe, readonly Timeframe[]> = {
  "15m": ["1h", "4h"],
  "1h": ["4h", "1d"],
  "4h": ["1d"],
  "1d": [],
};

/** Everything that confirms zones on `timeframe`: downloaded candles, plus weekly built from daily. */
export function buildHigher(
  timeframe: Timeframe,
  closed: Candle[],
  downloaded: Partial<Record<Timeframe, Candle[]>>,
): HigherTimeframe[] {
  const out: HigherTimeframe[] = [];
  for (const tf of HIGHER_TIMEFRAMES[timeframe]) {
    const candles = downloaded[tf];
    if (candles?.length) out.push({ label: tf, candles });
  }
  const daily = timeframe === "1d" ? closed : timeframe === "4h" ? downloaded["1d"] : undefined;
  if (daily?.length) out.push({ label: "1w", candles: weeklyFromDaily(daily) });
  return out;
}
