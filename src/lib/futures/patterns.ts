import { detectLevels } from "@/lib/analysis/levels";
import type { LevelsResult } from "@/lib/analysis/types";
import { trendOf } from "@/lib/signal/engine";
import { TIMEFRAME_MS, type Candle, type Timeframe } from "@/lib/types";
import { readStructure, type Pivot } from "./structure";
import { replay, strengthOf, toResult } from "./trade";
import { PATTERN_IDS, type FuturesSignal, type PatternId, type RuleResult } from "./types";

/**
 * Strategy 1: three separate chart patterns on one timeframe, long and short.
 * d = +1 long, -1 short; every rule is written once and mirrored with d.
 */

const SWING = 2; // ATRs that confirm a swing
const TARGET_R = 2;
const MIN_RR = 1.5;
/** Candles needed before the first decision. */
export const WARMUP = 150;
const LEVEL_WINDOW = 400;
/** The return to the shoulder must come within this many candles. */
const QM_WAIT = 60;

interface Draft {
  d: 1 | -1;
  /** Raw stop before the noise buffer. */
  stop: number;
  title: string;
  reasons: string[];
  level: FuturesSignal["level"];
  /** 0..1 */
  quality: number;
  srBonus: number;
}

const word = (d: 1 | -1) => (d > 0 ? "صعودی" : "نزولی");

/** Swing the market respected before, close to `price`. */
function earlierTouches(pivots: Pivot[], price: number, tol: number, before: number): number {
  return pivots.filter((p) => p.index < before && Math.abs(p.price - price) <= tol).length;
}

export async function runPatterns(
  candles: Candle[],
  timeframe: Timeframe,
  pause?: () => Promise<void>,
): Promise<Record<PatternId, RuleResult>> {
  const s = readStructure(candles, SWING);
  const step = TIMEFRAME_MS[timeframe];
  const levelMemo = new Map<number, LevelsResult>();
  const levelsAt = (i: number) => {
    let v = levelMemo.get(i);
    if (!v) {
      v = detectLevels(candles.slice(Math.max(0, i + 1 - LEVEL_WINDOW), i + 1), timeframe, { sensitivity: "medium", maxPerSide: 5, higher: [] });
      levelMemo.set(i, v);
    }
    return v;
  };
  const rejected: Partial<Record<PatternId, { index: number; text: string }>> = {};

  /** Turns a pattern into a trade, or drops it when there is no room for a sensible one. */
  const finish = (id: PatternId, i: number, w: Draft): FuturesSignal | null => {
    const { d } = w;
    const c = candles[i];
    const unit = s.atr[i];
    const entry = c.close;
    const drop = (text: string) => {
      rejected[id] = { index: i, text: `${w.title}: ${text}` };
      return null;
    };
    let risk = d * (entry - w.stop) + 0.25 * unit;
    risk = Math.max(risk, 0.8 * unit); // closer is inside the normal noise
    if (risk > 4 * unit) return drop("حد ضرر خیلی دور می‌شد.");
    const stop = entry - d * risk;
    if (stop <= 0) return drop("حد ضرر معتبری ندارد.");
    const lv = levelsAt(i);
    const walls = (d > 0 ? lv.resistances.map((z) => z.low) : lv.supports.map((z) => z.high)).map((p) => d * (p - entry)).filter((x) => x > 0.3 * unit);
    const room = Math.min(...walls, Infinity);
    const gain = Math.min(TARGET_R * risk, room);
    const target = entry + d * gain;
    if (target <= 0) return drop("هدف معتبری ندارد.");
    if (gain / risk < MIN_RR) return drop(`${d > 0 ? "مقاومت" : "حمایت"} بعدی خیلی نزدیک است و سود به ضرر کمتر از ${MIN_RR.toLocaleString("fa-IR")} می‌شد.`);

    const vols = candles.slice(Math.max(0, i - 20), i).map((x) => x.volume);
    const avg = vols.reduce((a, b) => a + b, 0) / vols.length;
    const rel = avg > 0 ? c.volume / avg : 1;
    const trend = trendOf(candles.slice(Math.max(0, i - 299), i + 1), step);
    const withTrend = trend === (d > 0 ? "up" : "down");
    const against = trend === (d > 0 ? "down" : "up");
    const score = strengthOf([
      ["کیفیت الگو", w.quality, 40],
      ["روند همین تایم‌فریم", withTrend ? 1 : against ? 0 : 0.4, 25],
      ["حمایت / مقاومت", w.srBonus, 20],
      ["حجم", (rel - 0.8) / 1.2, 15],
    ]);
    return {
      side: d > 0 ? "long" : "short",
      timeframe,
      time: c.time,
      entry,
      stop,
      target,
      rr: gain / risk,
      limit: entry + d * 0.2 * risk,
      ...score,
      title: w.title,
      reasons: [
        ...w.reasons,
        withTrend ? "روند این تایم‌فریم هم موافق است." : against ? "⚠ این سیگنال خلاف روند این تایم‌فریم است؛ ریسکش بیشتر است." : "این تایم‌فریم روند مشخصی ندارد.",
      ],
      level: w.level,
    };
  };

  /** A strong zone or an earlier swing near `price`: 0 = none. */
  const srNear = (i: number, d: 1 | -1, prices: number[], before: number): number => {
    const tol = 0.5 * s.atr[i];
    const lv = levelsAt(i);
    const zones = d > 0 ? lv.supports : lv.resistances;
    const zone = Math.max(0, ...zones.filter((z) => prices.some((p) => p >= z.low - tol && p <= z.high + tol)).map((z) => z.strength / 100));
    const seen = s.pivots.slice(0, s.known[i]);
    const swings = Math.max(...prices.map((p) => earlierTouches(seen, p, tol, before)));
    return Math.max(zone, Math.min(1, swings * 0.4));
  };

  const rules: Record<PatternId, (i: number) => FuturesSignal | null> = {
    /**
     * Short: high (left shoulder) → low → higher high (head) → close below that low →
     * price comes back to the shoulder and is refused. The shoulder or head must lie on a level.
     */
    quasimodo(i) {
      const c = candles[i];
      const unit = s.atr[i];
      for (let b = s.breaks.length - 1; b >= 0; b--) {
        const brk = s.breaks[b];
        if (brk.index >= i) continue;
        if (i - brk.index > QM_WAIT) return null;
        const d = brk.dir;
        const at = s.pivots.indexOf(brk.pivot);
        const head = s.pivots[at + 1];
        const shoulder = s.pivots[at - 1];
        // The head must be the swing right after the broken one, known before the break.
        if (!head || !shoulder || head.confirmedAt > brk.index) continue;
        if (d * (shoulder.price - head.price) < 0.3 * unit) continue; // head beyond the shoulder
        const line = shoulder.price;
        const near = (x: Candle) => (d > 0 ? x.low <= line + 0.25 * unit : x.high >= line - 0.25 * unit);
        // First return only, and the head must have held since.
        let dead = false;
        let earlier = false;
        for (let k = brk.index + 1; k <= i; k++) {
          if (d * (candles[k].close - head.price) < 0) dead = true;
          if (k < i && near(candles[k]) && d * (candles[k].close - candles[k].open) > 0 && d * (candles[k].close - line) > 0) earlier = true;
        }
        if (dead || earlier || !near(c)) continue;
        if (!(d * (c.close - c.open) > 0 && d * (c.close - line) > 0)) continue;
        const sr = srNear(i, d, [line, head.price], shoulder.index);
        const title = `کوازیمودو ${word(d)}`;
        if (sr === 0) {
          rejected.quasimodo = { index: i, text: `${title}: روی حمایت یا مقاومت معتبری نبود.` };
          continue;
        }
        const depth = Math.abs(shoulder.price - head.price) / unit;
        return finish("quasimodo", i, {
          d,
          stop: head.price,
          title,
          reasons: [
            d > 0
              ? "یک کف، بعد کف پایین‌تر (سر) ساخته شد و سپس قیمت بالای سقف بین آن دو بسته شد: فروشنده‌ها ضعیف شده‌اند."
              : "یک سقف، بعد سقف بالاتر (سر) ساخته شد و سپس قیمت زیر کف بین آن دو بسته شد: خریدارها ضعیف شده‌اند.",
            `قیمت به خط شانه چپ برگشت، که روی ${d > 0 ? "حمایت" : "مقاومت"} است، و کندل ${word(d)} بسته شد.`,
          ],
          level: { low: Math.min(line, head.price), high: Math.max(line, head.price), name: "شانه تا سر کوازیمودو" },
          quality: 0.6 + Math.min(0.4, depth * 0.15),
          srBonus: sr,
        });
      }
      return null;
    },

    /** Close beyond the last confirmed swing: with the structure = BOS, against it = CHoCH. */
    structure(i) {
      const brk = s.breakAt[i];
      if (!brk) return null;
      const { dir: d, kind, pivot } = brk;
      const c = candles[i];
      const unit = s.atr[i];
      const title = `${kind} ${word(d)}`;
      const beyond = (d * (c.close - pivot.price)) / unit;
      if (beyond > 1.5) {
        rejected.structure = { index: i, text: `${title}: قیمت بیش از حد از سطح شکست دور شده بود.` };
        return null;
      }
      const recent = candles.slice(Math.max(0, i - 7), i + 1);
      const swing = d > 0 ? Math.min(...recent.map((x) => x.low)) : Math.max(...recent.map((x) => x.high));
      const range = c.high - c.low;
      const body = range > 0 ? Math.abs(c.close - c.open) / range : 0;
      const side = d > 0 ? "سقف" : "کف";
      return finish("structure", i, {
        d,
        // Behind the swing the break started from, but at most 2.5 ATR away.
        stop: d > 0 ? Math.max(swing, c.close - 2.25 * unit) : Math.min(swing, c.close + 2.25 * unit),
        title,
        reasons: [
          kind === "CHoCH"
            ? `یک کندل کامل ${d > 0 ? "بالای" : "زیر"} آخرین ${side} بسته شد؛ ساختار ${word(d > 0 ? -1 : 1)} قبلی شکسته و ممکن است جهت بازار عوض شده باشد.`
            : `یک کندل کامل ${d > 0 ? "بالای" : "زیر"} آخرین ${side} بسته شد؛ ساختار ${word(d)} ادامه دارد.`,
        ],
        level: { low: pivot.price, high: pivot.price, name: `${side} شکسته‌شده` },
        quality: 0.35 + 0.35 * body + Math.min(0.3, beyond * 0.4),
        srBonus: srNear(i, d, [pivot.price], pivot.index),
      });
    },

    /** The wick runs the stops beyond a swing, the candle closes back inside. */
    sweep(i) {
      const c = candles[i];
      const unit = s.atr[i];
      const range = c.high - c.low;
      if (!(range > 0)) return null;
      const seen = s.pivots.slice(Math.max(0, s.known[i] - 14), s.known[i]);
      for (const d of [1, -1] as const) {
        const wick = d > 0 ? Math.min(c.open, c.close) - c.low : c.high - Math.max(c.open, c.close);
        if (wick / range < 0.45) continue;
        const swept = seen.filter((p) => {
          if (p.type !== (d > 0 ? "low" : "high") || i - p.index < 5) return false;
          if (p.brokenAt !== null && p.brokenAt <= i) return false;
          const poke = d > 0 ? p.price - c.low : c.high - p.price;
          if (poke < 0.1 * unit || d * (c.close - p.price) <= 0 || d * (c.open - p.price) <= 0) return false;
          // Liquidity is taken once: nothing may have reached beyond it before.
          for (let k = p.index + 1; k < i; k++) if (d > 0 ? candles[k].low < p.price : candles[k].high > p.price) return false;
          return true;
        });
        if (swept.length === 0) continue;
        const level = d > 0 ? Math.min(...swept.map((p) => p.price)) : Math.max(...swept.map((p) => p.price));
        const oldest = Math.min(...swept.map((p) => p.index));
        const what = d > 0 ? "کف" : "سقف";
        return finish("sweep", i, {
          d,
          stop: d > 0 ? c.low : c.high,
          title: `Liquidity Sweep ${word(d)}`,
          reasons: [
            `سایه کندل از ${what} قبلی${swept.length > 1 ? ` (${swept.length.toLocaleString("fa-IR")} ${what} هم‌زمان)` : ""} رد شد و حد ضررهای پشت آن را جمع کرد، ولی کندل دوباره ${d > 0 ? "بالای" : "زیر"} آن بسته شد.`,
            `یعنی شکست ${what} دروغی بوده و ${d > 0 ? "خریدارها" : "فروشنده‌ها"} قیمت را برگردانده‌اند.`,
          ],
          level: { low: level, high: level, name: `${what} جاروشده` },
          quality: 0.4 + 0.4 * (wick / range) + (swept.length > 1 ? 0.2 : 0),
          srBonus: srNear(i, d, [level], oldest),
        });
      }
      return null;
    },
  };

  const none: Record<PatternId, string> = {
    quasimodo: "الگوی کوازیمودو روی حمایت یا مقاومت کامل نشده است.",
    structure: "در کندل‌های اخیر سقف یا کف مهمی شکسته نشده است.",
    sweep: "در کندل‌های اخیر سقف یا کفی جارو نشده است.",
  };
  const last = candles.length - 1;
  const out = {} as Record<PatternId, RuleResult>;
  for (const id of PATTERN_IDS) {
    const r = await replay(candles, Math.min(WARMUP, last), rules[id], pause);
    const why = rejected[id];
    out[id] = toResult(r, last, why && last - why.index < 3 ? `رد شد: ${why.text}` : none[id]);
  }
  return out;
}

export interface Choice {
  signal: FuturesSignal | null;
  pattern: PatternId | null;
  /** Enabled patterns that point the same way. */
  agree: PatternId[];
  note: string;
}

/**
 * One answer from the patterns the user switched on. Opposite signals cancel each other:
 * the newer one wins, and on the same candle there is no trade.
 */
export function choosePattern(rules: Record<PatternId, RuleResult>, enabled: readonly PatternId[]): Choice {
  const found = PATTERN_IDS.filter((id) => enabled.includes(id) && rules[id].signal).map((id) => ({ id, s: rules[id].signal! }));
  if (found.length === 0) return { signal: null, pattern: null, agree: [], note: enabled.length ? "هیچ‌کدام از الگوهای روشن الان سیگنال ندارند." : "هیچ الگویی روشن نیست." };
  const newest = Math.max(...found.map((f) => f.s.time));
  const top = found.filter((f) => f.s.time === newest);
  if (new Set(top.map((f) => f.s.side)).size > 1) {
    return { signal: null, pattern: null, agree: [], note: `${top.map((f) => f.s.title).join(" و ")} هم‌زمان خلاف هم‌اند؛ معامله نکن.` };
  }
  const best = top.reduce((a, b) => (b.s.strength > a.s.strength ? b : a));
  const agree = found.filter((f) => f.s.side === best.s.side).map((f) => f.id);
  const against = found.filter((f) => f.s.side !== best.s.side);
  return { signal: best.s, pattern: best.id, agree, note: against.length ? `${against.map((f) => f.s.title).join(" و ")} قدیمی‌تر و خلاف این جهت بود؛ جدیدترین الگو ملاک است.` : "" };
}
