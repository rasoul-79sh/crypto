import { analyzeCandles, type AnalysisResult, type HigherTimeframe, type PriceZone, type TrendDirection } from "@/lib/analysis";
import { atr, ema, rsi } from "@/lib/analysis/indicators";
import { buildHigher, weeklyFromDaily } from "@/lib/analysis/pivots";
import { detectReversals, PATTERN_LABEL } from "@/lib/analysis/reversals";
import { averageRange, zigzagPivots } from "@/lib/analysis/swings";
import { detectTrend } from "@/lib/analysis/trend";
import { TIMEFRAME_MS, type Candle, type Timeframe } from "@/lib/types";

/**
 * Spot (buy-only) entry rules. The SAME function decides the live signal and every
 * trade of the backtest, and it only ever sees candles that were closed at that moment,
 * so the reported chance describes exactly the rule the user sees.
 */

export type SetupId = "reversal" | "retest" | "pullback" | "momentum";
export const SETUP_LABEL: Record<SetupId, string> = {
  reversal: "کندل بازگشتی روی حمایت",
  retest: "شکست مقاومت و برگشت به آن",
  pullback: "پولبک در روند صعودی",
  momentum: "شکست سقف با حجم بالا (مومنتوم)",
};

export interface ZoneLite {
  low: number;
  high: number;
  strength: number;
}

export interface TradePlan {
  entry: number;
  stop: number;
  target: number;
  /** Possible gain divided by possible loss. */
  rr: number;
  /** The target is just below a resistance (otherwise it is a fixed 2 × risk). */
  atResistance: boolean;
  /** The stop is just below a support or the recent low (otherwise a fixed 2 ATR). */
  underSupport: boolean;
}

export interface Check {
  id: "trend" | "higher" | "btc" | "place" | "candle" | "volume" | "rsi" | "rr";
  label: string;
  /** null = unknown or neutral. */
  ok: boolean | null;
  detail: string;
}

export interface Condition {
  /** ema = the 20-candle average in a rising trend; breakout = a resistance or the recent high. */
  kind: "support" | "ema" | "breakout";
  /** Price to wait for. */
  trigger: number;
  plan: TradePlan;
}

export interface Evaluation {
  /** Every trend filter allows buying. */
  allowed: boolean;
  setup: SetupId | null;
  plan: TradePlan | null;
  conditions: Condition[];
  checks: Check[];
  /** Plan of someone who buys at the last close whatever the verdict. */
  anyPlan: TradePlan;
  trend: TrendDirection;
  higherTrend: TrendDirection | null;
  btcTrend: TrendDirection | null;
  /** A close above this price would change the picture while the trend is not up. */
  recheckAbove: number | null;
  supports: ZoneLite[];
  resistances: ZoneLite[];
  atr: number;
  recentLow: number;
  lastClose: number;
  /** A bearish reversal candle closed within the last two candles. */
  bearishCandle: string | null;
}

export const MIN_RR = 1.5;
export const TARGET_R = 2;
export const MAX_HOLD = 60;
/** Assumed fee of one buy or sell on spot. */
export const FEE = 0.001;

/** The bigger trend that must not be against a trade on each timeframe. */
export const TREND_TF: Record<Timeframe, Timeframe | "1w"> = { "15m": "4h", "1h": "4h", "4h": "1d", "1d": "1w" };
const DIR: Record<TrendDirection, string> = { up: "صعودی", down: "نزولی", neutral: "خنثی" };
const TF_NAME: Record<Timeframe | "1w", string> = { "15m": "۱۵ دقیقه", "1h": "۱ ساعته", "4h": "۴ ساعته", "1d": "روزانه", "1w": "هفتگی" };

/** Trend only (no levels): cheap enough to call for every candle. */
export function trendOf(candles: Candle[], stepMs: number): TrendDirection | null {
  if (candles.length < 60) return null;
  const unit = averageRange(candles, 100);
  return detectTrend(candles, zigzagPivots(candles, unit * 2.5), unit * 0.25, stepMs, 100).direction;
}

/** Stop below the support or recent low, target at 2 × risk or just before the first resistance. */
export function makePlan(entry: number, supports: ZoneLite[], resistances: ZoneLite[], unit: number, recentLow: number): TradePlan {
  const lows = supports.filter((z) => z.low < entry && z.high > entry - 3 * unit).map((z) => z.low);
  if (recentLow < entry) lows.push(recentLow);
  const usable = lows.map((l) => l - 0.25 * unit).filter((l) => l > 0 && entry - l <= 3 * unit);
  const underSupport = usable.length > 0;
  let stop = underSupport ? Math.min(...usable) : entry - 2 * unit;
  stop = Math.min(stop, entry - 0.8 * unit); // closer than this is inside the normal noise
  stop = Math.max(stop, entry * 0.05);
  const risk = entry - stop;
  let target = entry + TARGET_R * risk;
  const wall = Math.min(...resistances.map((z) => z.low).filter((l) => l > entry + 0.3 * unit), Infinity);
  const atResistance = wall < target;
  if (atResistance) target = wall;
  return { entry, stop, target, rr: (target - entry) / risk, atResistance, underSupport };
}

const lite = (z: PriceZone): ZoneLite => ({ low: z.low, high: z.high, strength: z.strength });

export interface EvaluateInput {
  closed: Candle[];
  timeframe: Timeframe;
  higher: HigherTimeframe[];
  higherTrend: TrendDirection | null;
  /** null = unknown, or the coin is Bitcoin itself. */
  btcTrend: TrendDirection | null;
}

/** The trend filters: this timeframe up (or at least neutral under a rising bigger trend), nothing pointing down. */
export function trendAllows(trend: TrendDirection, higher: TrendDirection | null, btc: TrendDirection | null): boolean {
  if (trend === "down" || higher === "down" || btc === "down") return false;
  return trend === "up" || higher === "up";
}

export function evaluate({ closed, timeframe, higher, higherTrend, btcTrend }: EvaluateInput): Evaluation {
  const a: AnalysisResult = analyzeCandles(closed, timeframe, { higher });
  const n = closed.length;
  const last = closed[n - 1];
  const prev = closed[n - 2];
  const atrs = atr(closed, 14);
  const unit = atrs[n - 1] > 0 ? atrs[n - 1] : a.averageRange;
  const closes = closed.map((c) => c.close);
  const e20 = ema(closes, 20)[n - 1];
  const e50 = ema(closes, 50)[n - 1];
  const rsiNow = rsi(closes, 14).values[n - 1];
  const vols = closed.slice(-21, -1).map((c) => c.volume);
  const avgVol = vols.reduce((x, y) => x + y, 0) / vols.length;
  const relVol = avgVol > 0 ? last.volume / avgVol : null;
  const recentLow = Math.min(...closed.slice(-3).map((c) => c.low));
  const trend = a.trend.direction;
  const { supports, resistances } = a.levels;

  const support = supports.find((z) => recentLow <= z.high + 0.5 * unit && last.close >= z.low) ?? null;
  const patterns = detectReversals(closed.slice(-80));
  const fresh = (dir: "up" | "down") =>
    patterns.findLast((s) => s.direction === dir && s.status !== "failed" && s.index >= Math.min(n, 80) - 2) ?? null;
  const bull = fresh("up");
  const bear = fresh("down");
  const green = last.close > last.open && last.close > prev.close;
  const nearEma = trend === "up" && recentLow <= e20 + 0.3 * unit && last.close > e50;
  const top40 = Math.max(...closed.slice(-41, -1).map((c) => c.high));
  const strongBreak = last.close > top40 && relVol !== null && relVol >= 1.3 && last.close - last.open >= 0.5 * (last.high - last.low);

  const allowed = trendAllows(trend, higherTrend, btcTrend);
  let setup: SetupId | null = null;
  if (bull && support && bull.low <= support.high + 0.5 * unit) setup = "reversal";
  else if (support?.flipped && green && last.close >= support.high) setup = "retest";
  else if (trend === "up" && green && (nearEma || support)) setup = "pullback";
  else if (trend === "up" && strongBreak && last.close - e20 < 4 * unit) setup = "momentum";

  const s = supports.map(lite);
  const r = resistances.map(lite);
  const anyPlan = makePlan(last.close, s, r, unit, recentLow);
  const hot = rsiNow >= 75 && setup !== "momentum";
  const goodRr = anyPlan.rr >= MIN_RR - 1e-9;
  const valid = allowed && setup !== null && goodRr && !hot;

  const place = support
    ? `قیمت روی حمایت با امتیاز ${support.strength} است${support.flipped ? " (قبلاً مقاومت بوده و شکسته شده)" : ""}.`
    : nearEma
      ? "قیمت تا میانگین متحرک EMA20 اصلاح کرده است."
      : strongBreak
        ? "قیمت سقف ۴۰ کندل اخیر را شکسته است."
        : "قیمت وسط راه است؛ نه روی حمایت است و نه مقاومتی را تازه شکسته.";
  const vsTrend = (t: TrendDirection | null) => (t === null ? null : t === "up" ? true : t === "down" ? false : null);
  const checks: Check[] = [
    { id: "trend", label: `روند ${TF_NAME[timeframe]}`, ok: vsTrend(trend), detail: `روند این تایم‌فریم ${DIR[trend]} است.` },
    {
      id: "higher",
      label: `روند ${TF_NAME[TREND_TF[timeframe]]}`,
      ok: vsTrend(higherTrend),
      detail: higherTrend ? `روند بزرگ‌تر ${DIR[higherTrend]} است.` : "برای روند بزرگ‌تر کندل کافی وجود ندارد.",
    },
    ...(btcTrend === null
      ? []
      : [{ id: "btc" as const, label: "روند بیت‌کوین", ok: vsTrend(btcTrend), detail: `بیت‌کوین در تایم ${TF_NAME[TREND_TF[timeframe]]} ${DIR[btcTrend]} است.` }]),
    { id: "place", label: "جای خرید", ok: !!support || nearEma || strongBreak, detail: place },
    {
      id: "candle",
      label: "کندل",
      ok: bull || green ? true : bear ? false : null,
      detail: bull
        ? `${PATTERN_LABEL[bull.pattern].up} دیده شد.`
        : bear
          ? `${PATTERN_LABEL[bear.pattern].down} دیده شد.`
          : green
            ? "آخرین کندل صعودی بسته شده است."
            : "هنوز کندل صعودی تأییدکننده بسته نشده است.",
    },
    {
      id: "volume",
      label: "حجم",
      ok: relVol === null ? null : relVol >= 1.2 ? true : null,
      detail: relVol === null ? "حجم در دسترس نیست." : `حجم آخرین کندل ${relVol.toFixed(1)} برابر معمول است.`,
    },
    {
      id: "rsi",
      label: "RSI",
      ok: Number.isFinite(rsiNow) ? (rsiNow >= 75 ? false : rsiNow >= 70 ? null : true) : null,
      detail: Number.isFinite(rsiNow) ? `RSI برابر ${rsiNow.toFixed(0)} است${rsiNow >= 70 ? "؛ بازار داغ است" : ""}.` : "RSI قابل محاسبه نیست.",
    },
    {
      id: "rr",
      label: "سود به ضرر",
      ok: goodRr,
      detail: `سود احتمالی ${anyPlan.rr.toFixed(1)} برابر ضرر احتمالی است${goodRr ? "" : `؛ حداقل ${MIN_RR} لازم است چون مقاومت نزدیک است`}.`,
    },
  ];

  const conditions: Condition[] = [];
  if (allowed && !valid) {
    // Nearest place below that leaves enough room to the next resistance.
    const dips: { kind: Condition["kind"]; trigger: number; low: number }[] = s
      .filter((z) => z.low < last.close && last.close - z.high <= 10 * unit)
      .map((z) => ({ kind: "support", trigger: Math.min(z.high, last.close), low: z.low }));
    if (trend === "up" && e20 < last.close) dips.push({ kind: "ema", trigger: e20, low: e20 - unit });
    dips.sort((x, y) => y.trigger - x.trigger);
    for (const d of dips) {
      const plan = makePlan(d.trigger, s, r, unit, d.low);
      if (plan.rr < MIN_RR) continue;
      conditions.push({ kind: d.kind, trigger: d.trigger, plan });
      break;
    }
    // Nearest resistance (or the recent high) with free space above it.
    const walls = r.filter((z) => z.high > last.close).map((z) => ({ low: z.low, high: z.high, strength: z.strength }));
    if (top40 > last.close) walls.push({ low: top40 - unit, high: top40, strength: 0 });
    walls.sort((x, y) => x.high - y.high);
    for (const w of walls) {
      if (w.high - last.close > 10 * unit) break;
      const plan = makePlan(w.high, [w], r.filter((z) => z.low > w.high), unit, w.low);
      if (plan.rr < MIN_RR) continue;
      conditions.push({ kind: "breakout", trigger: w.high, plan });
      break;
    }
  }

  const swingHigh = [a.trend.lastSwingHigh?.price ?? 0, top40].find((p) => p > last.close) ?? null;
  return {
    allowed,
    setup: valid ? setup : null,
    plan: valid ? anyPlan : null,
    conditions,
    checks,
    anyPlan,
    trend,
    higherTrend,
    btcTrend,
    recheckAbove: !allowed && trend !== "up" && swingHigh !== null ? swingHigh : null,
    supports: s,
    resistances: r,
    atr: unit,
    recentLow,
    lastClose: last.close,
    bearishCandle: bear ? PATTERN_LABEL[bear.pattern].down : null,
  };
}

/* ---------- history the decision may use at a given moment ---------- */

export interface History {
  timeframe: Timeframe;
  closed: Candle[];
  /** Closed candles of the higher timeframes. */
  downloaded: Partial<Record<Timeframe, Candle[]>>;
  /** Bitcoin on the bigger timeframe (daily for 1w); null when the coin is Bitcoin. */
  btc: Candle[] | null;
}

/** Number of candles that were already closed at `now` (list is sorted by time). */
export function closedCount(candles: Candle[], stepMs: number, now: number): number {
  let lo = 0;
  let hi = candles.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (candles[mid].time + stepMs <= now) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Builds the input of `evaluate` as it was when candle `i` closed. Trends are remembered between calls. */
export function timeMachine(h: History) {
  const step = TIMEFRAME_MS[h.timeframe];
  const big = TREND_TF[h.timeframe];
  const memo = new Map<string, TrendDirection | null>();
  const bigTrend = (name: string, source: Candle[], now: number): TrendDirection | null => {
    const srcStep = big === "1w" ? TIMEFRAME_MS["1d"] : TIMEFRAME_MS[big];
    const count = closedCount(source, srcStep, now);
    const key = `${name}:${count}`;
    if (!memo.has(key)) {
      const seen = source.slice(0, count);
      memo.set(key, big === "1w" ? trendOf(weeklyFromDaily(seen), 7 * TIMEFRAME_MS["1d"]) : trendOf(seen, srcStep));
    }
    return memo.get(key)!;
  };
  return {
    trends(i: number) {
      const now = h.closed[i].time + step;
      const source = big === "1w" ? h.closed : (h.downloaded[big] ?? []);
      return { higherTrend: bigTrend("coin", source, now), btcTrend: h.btc ? bigTrend("btc", h.btc, now) : null };
    },
    at(i: number): EvaluateInput {
      const now = h.closed[i].time + step;
      const closed = h.closed.slice(0, i + 1);
      const downloaded: Partial<Record<Timeframe, Candle[]>> = {};
      for (const [tf, list] of Object.entries(h.downloaded) as [Timeframe, Candle[]][]) {
        downloaded[tf] = list.slice(0, closedCount(list, TIMEFRAME_MS[tf], now));
      }
      return { closed, timeframe: h.timeframe, higher: buildHigher(h.timeframe, closed, downloaded), ...this.trends(i) };
    },
  };
}
