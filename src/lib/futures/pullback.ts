import { detectLevels } from "@/lib/analysis/levels";
import type { PriceZone } from "@/lib/analysis/types";
import { closedCount } from "@/lib/signal/engine";
import { TIMEFRAME_MS, type Candle, type Timeframe } from "@/lib/types";
import { readStructure, readTrend, SWING } from "./structure";
import { FRESH, recordOf, replay, ROUND_TRIP, strengthOf, type Trade } from "./trade";
import { WINDOWS, type Check, type EntryZone, type FuturesSignal, type FuturesView, type Side, type TradeRecord, type Trends, type WaitPlan, type Windows } from "./types";

/**
 * The futures strategy: daily and 4h trend must agree. In that direction, wait until price
 * comes back to a support (up) / resistance (down) and a 15m candle turns there, then enter.
 * The 1h trend only makes a signal stronger or weaker.
 *
 * One function decides the live signal, the zone to wait for and every backtest trade. It sees
 * closed candles only, and of each timeframe only the last WINDOWS[tf] ones.
 */

export const MIN_RR = 1.5;
/** A target further than this many times the risk is rarely reached while a trade is open. */
const MAX_R = 4;
/** Zones further away than this many 4h ATRs are not worth waiting for. */
const MAX_WAIT_DISTANCE = 5;
const TF_FA: Record<Timeframe, string> = { "15m": "۱۵ دقیقه", "1h": "۱ ساعته", "4h": "۴ ساعته", "1d": "روزانه" };
const DIR_FA = { up: "صعودی", down: "نزولی", neutral: "بدون روند" } as const;
const fa = (n: number, digits = 0) => n.toLocaleString("fa-IR", { maximumFractionDigits: digits });

export type FuturesCandles = Record<Timeframe, Candle[]>;

interface Levels {
  supports: EntryZone[];
  resistances: EntryZone[];
}

interface Look {
  signal: FuturesSignal | null;
  wait: WaitPlan | null;
  checks: Check[];
  /** Short reason why there is no signal. */
  why: string;
}

const sideOf = (t: Trends): Side | null =>
  t["1d"]?.direction === "up" && t["4h"]?.direction === "up" ? "long" : t["1d"]?.direction === "down" && t["4h"]?.direction === "down" ? "short" : null;

/** Trends as known at a moment; remembered per closed candle. */
export function trendReader(data: Pick<FuturesCandles, "1d" | "4h" | "1h">, windows: Windows = WINDOWS) {
  const memo = new Map<string, ReturnType<typeof readTrend>>();
  const read = (tf: "1d" | "4h" | "1h", now: number) => {
    const count = closedCount(data[tf], TIMEFRAME_MS[tf], now);
    const key = `${tf}${count}`;
    let v = memo.get(key);
    if (v === undefined) {
      v = readTrend(data[tf].slice(Math.max(0, count - windows[tf]), count));
      memo.set(key, v);
    }
    return v;
  };
  return (now: number): { trends: Trends; side: Side | null } => {
    const trends = { "1d": read("1d", now), "4h": read("4h", now), "1h": read("1h", now) };
    return { trends, side: sideOf(trends) };
  };
}

const zoneOf = (z: PriceZone): EntryZone => {
  const tf = (["4h", "1h"] as const).find((t) => z.timeframes.includes(t)) ?? "15m";
  return { low: z.low, high: z.high, score: z.strength, name: `${z.kind === "support" ? "حمایت" : "مقاومت"} ${TF_FA[tf]}` };
};

/** Turning candle in direction d, by name; null when the candle confirms nothing. */
function turningCandle(c: Candle, p: Candle, d: 1 | -1, unit: number): string | null {
  const range = c.high - c.low;
  if (!(range >= 0.6 * unit)) return null;
  const word = d > 0 ? "صعودی" : "نزولی";
  const body = d * (c.close - c.open);
  const tail = d > 0 ? Math.min(c.open, c.close) - c.low : c.high - Math.max(c.open, c.close);
  if (tail >= 0.6 * range && d * (c.close - (c.high + c.low) / 2) > 0) return `پین‌بار ${word}`;
  if (body < 0.5 * range) return null;
  if (d * (p.close - p.open) < 0 && d * (c.open - p.close) <= 0.05 * unit && d * (c.close - p.open) > 0) return `اینگالفینگ ${word}`;
  return d * (c.close - (d > 0 ? p.high : p.low)) > 0 ? `کندل ${word} قوی` : null;
}

export function pullbackRule(data: FuturesCandles, windows: Windows = WINDOWS) {
  const candles = data["15m"];
  const step = TIMEFRAME_MS["15m"];
  const trendsAt = trendReader(data, windows);
  const swingMemo = new Map<string, Levels>();
  const levelMemo = new Map<number, Levels>();
  const atrLine = readStructure(candles, SWING).atr;

  const last = (tf: Timeframe, now: number) => {
    const count = closedCount(data[tf], TIMEFRAME_MS[tf], now);
    return data[tf].slice(Math.max(0, count - windows[tf]), count);
  };

  /** Unbroken 1h and 4h swings: levels of their own where the zone detector has too few touches. */
  const swingsAt = (now: number): Levels => {
    const out: Levels = { supports: [], resistances: [] };
    for (const tf of ["4h", "1h"] as const) {
      const cs = last(tf, now);
      const key = `${tf}${cs[cs.length - 1]?.time}`;
      let v = swingMemo.get(key);
      if (!v) {
        const s = readStructure(cs, SWING);
        const half = 0.15 * (s.atr[s.atr.length - 1] ?? 0);
        const own: Levels = { supports: [], resistances: [] };
        for (const p of s.pivots.slice(-8)) {
          // Checked against every later close, not only against the ones before the next swing.
          const held = cs.slice(p.index + 1).every((c) => (p.type === "low" ? c.close > p.price : c.close < p.price));
          if (!held) continue;
          (p.type === "low" ? own.supports : own.resistances).push({
            low: p.price - half,
            high: p.price + half,
            score: tf === "4h" ? 50 : 40,
            name: `${p.type === "low" ? "کف" : "سقف"} قبلی ${TF_FA[tf]}`,
          });
        }
        v = own;
        swingMemo.set(key, v);
      }
      out.supports.push(...v.supports);
      out.resistances.push(...v.resistances);
    }
    return out;
  };

  const levelsAt = (i: number): Levels => {
    let v = levelMemo.get(i);
    if (!v) {
      const now = candles[i].time + step;
      const l = detectLevels(candles.slice(Math.max(0, i + 1 - windows["15m"]), i + 1), "15m", {
        sensitivity: "medium",
        maxPerSide: 6,
        higher: [
          { label: "1h", candles: last("1h", now) },
          { label: "4h", candles: last("4h", now) },
        ],
      });
      const extra = swingsAt(now);
      const join = (main: EntryZone[], more: EntryZone[]) => {
        const all = [...main];
        for (const z of more) if (all.every((k) => z.low > k.high || z.high < k.low)) all.push(z);
        return all;
      };
      v = { supports: join(l.supports.map(zoneOf), extra.supports), resistances: join(l.resistances.map(zoneOf), extra.resistances) };
      levelMemo.set(i, v);
    }
    return v;
  };

  /** `full` = also report the checks and the zone to wait for; the backtest does not need them. */
  const look = (i: number, full = false): Look => {
    const now = candles[i].time + step;
    const { trends, side } = trendsAt(now);
    const checks = full ? trendChecks(trends, side) : [];
    const none = (why: string, wait: WaitPlan | null = null): Look => ({ signal: null, wait, checks, why });
    if (!side || i < 1) return none(sideNote(trends));

    const d = side === "long" ? 1 : -1;
    const long = d > 0;
    const c = candles[i];
    const unit = atrLine[i];
    const turned = turningCandle(c, candles[i - 1], d, unit);
    if (!turned && !full) return none("");

    const place = long ? "حمایت" : "مقاومت";
    const lv = levelsAt(i);
    const bases = long ? lv.supports : lv.resistances;
    const walls = long ? lv.resistances : lv.supports;
    const near = (z: EntryZone) => (long ? z.high : z.low); // the edge price meets first
    const far = (z: EntryZone) => (long ? z.low : z.high);

    /** Stop behind the zone and target at the next wall, for an entry at `entry`. */
    const planAt = (z: EntryZone, entry: number, tip: number) => {
      const behind = long ? Math.min(far(z), tip) : Math.max(far(z), tip);
      const risk = Math.max(d * (entry - behind) + 0.35 * unit, unit);
      const stop = entry - d * risk;
      const ahead = walls.filter((w) => d * (far2(w, d) - entry) > 0).sort((a, b) => d * (edge(a, d) - edge(b, d)))[0];
      const capped = !ahead || d * (edge(ahead, d) - entry) > MAX_R * risk;
      const target = capped ? entry + d * (ahead ? MAX_R : 2.5) * risk : edge(ahead, d);
      const cost = entry * ROUND_TRIP;
      const rr = (d * (target - entry) - cost) / (risk + cost);
      return { side, entry, stop, target, targetName: capped ? `${fa(ahead ? MAX_R : 2.5, 1)} برابر فاصله حد ضرر` : ahead.name, rr, zone: z };
    };

    const recent = candles.slice(Math.max(0, i - 2), i + 1);
    const tip = long ? Math.min(...recent.map((x) => x.low)) : Math.max(...recent.map((x) => x.high));
    const alive = bases.filter((z) => d * (c.close - far(z)) > 0);
    const touched = alive.filter((z) => d * (tip - near(z)) <= 0.3 * unit && d * (c.close - near(z)) <= 2 * unit);
    const fits = (p: { rr: number; stop: number; target: number }) => p.rr >= MIN_RR && p.stop > 0 && p.target > 0;
    // The strongest zone reached, but one with enough room to the target comes first.
    const plans = touched.map((z) => planAt(z, c.close, tip)).sort((a, b) => Number(fits(b)) - Number(fits(a)) || b.zone.score - a.zone.score);
    const plan = plans[0] ?? null;
    const at = plan?.zone ?? null;
    const roomy = plan !== null && fits(plan);

    let wait: WaitPlan | null = null;
    if (full && plan && roomy) wait = { ...plan, reached: true };
    else if (full) {
      const reach = MAX_WAIT_DISTANCE * (readStructure(last("4h", now), SWING).atr.at(-1) ?? 0);
      // Nearest zone at which an entry would leave enough room up to the target.
      const options = alive
        .filter((z) => !touched.includes(z) && d * (c.close - near(z)) <= reach)
        .map((z) => {
          const guess = near(z) + d * 0.3 * unit;
          const entry = d * (guess - c.close) > 0 ? c.close : guess;
          return { ...planAt(z, entry, far(z)), reached: false };
        })
        .filter(fits)
        .sort((a, b) => d * (near(b.zone) - near(a.zone)));
      wait = options[0] ?? null;
    }

    const later = "هنوز نوبت بررسی این شرط نرسیده است.";
    checks.push({
      label: `رسیدن به ${place}`,
      ok: !!at,
      detail: at ? `قیمت ۱۵ دقیقه به ${at.name} رسیده است (امتیاز ${fa(at.score)}).` : `قیمت هنوز به هیچ ${place} معتبری نرسیده است.`,
    });
    checks.push({
      label: "کندل برگشتی ۱۵ دقیقه",
      ok: at ? turned !== null : null,
      detail: !at ? later : turned ? `${turned} بسته شد.` : `کندل برگشتی ${long ? "صعودی" : "نزولی"} هنوز بسته نشده است.`,
    });
    checks.push({
      label: "سود به ضرر",
      ok: plan ? roomy : null,
      detail: plan ? `تا ${plan.targetName}، سود ${fa(Math.max(0, plan.rr), 1)} برابر ضرر است (بعد از کارمزد)${roomy ? "" : `؛ حداقل ${fa(MIN_RR, 1)} لازم است`}.` : later,
    });
    const next = wait ? "" : " فعلاً ناحیه مناسبی در نزدیکی قیمت نیست.";
    if (!at) return none(`روندها هم‌جهت‌اند، ولی قیمت هنوز به ناحیه ${long ? "خرید" : "فروش"} نرسیده است.${next}`, wait);
    if (!plan || !roomy) return none(`قیمت به ${at.name} رسیده، ولی فاصله تا ${plan?.targetName ?? "هدف"} برای سود کافی نیست.${wait ? " منتظر ناحیه بعدی باش." : next}`, wait);
    if (!turned) return none(`قیمت به ${at.name} رسیده؛ منتظر کندل برگشتی ${long ? "صعودی" : "نزولی"} در ۱۵ دقیقه باش.`, wait);

    const hour = trends["1h"]?.direction;
    const hourWith = hour === (long ? "up" : "down");
    const hourAgainst = hour === (long ? "down" : "up");
    const vols = candles.slice(Math.max(0, i - 20), i).map((x) => x.volume);
    const avg = vols.reduce((a, b) => a + b, 0) / vols.length;
    const rel = avg > 0 ? c.volume / avg : 1;
    const score = strengthOf([
      [`اعتبار ${place}`, at.score / 90, 30],
      ["روند ۱ ساعته", hourWith ? 1 : hourAgainst ? 0 : 0.5, 25],
      ["ناحیه تایم‌فریم بالاتر", at.name.endsWith(TF_FA["4h"]) ? 1 : at.name.endsWith(TF_FA["1h"]) ? 0.6 : 0, 15],
      ["سود به ضرر", (plan.rr - 1) / 2, 15],
      ["حجم کندل برگشتی", (rel - 0.8) / 1.2, 15],
    ]);
    return {
      wait,
      checks,
      why: "",
      signal: {
        ...plan,
        ...score,
        time: c.time,
        limit: c.close + d * 0.2 * Math.abs(plan.entry - plan.stop),
        title: `برگشت از ${at.name}`,
        reasons: [
          `روند روزانه و ۴ ساعته هر دو ${long ? "صعودی" : "نزولی"} است.`,
          `قیمت ۱۵ دقیقه به ${at.name} رسید و ${turned} داد.`,
          `حد ضرر پشت ${place} و حد سود روی ${plan.targetName} است.`,
          hourWith ? "روند ۱ ساعته هم موافق است." : hourAgainst ? "⚠ روند ۱ ساعته هنوز مخالف است؛ ریسک بیشتر است." : "روند ۱ ساعته جهت مشخصی ندارد.",
        ],
      },
    };
  };
  return { look, trendsAt };
}

/** Edges of a wall ahead: the one price meets first, and the one behind it. */
const edge = (z: EntryZone, d: 1 | -1) => (d > 0 ? z.low : z.high);
const far2 = (z: EntryZone, d: 1 | -1) => (d > 0 ? z.high : z.low);

function sideNote(t: Trends): string {
  if (!t["1d"] || !t["4h"]) return "سابقه این ارز برای تشخیص روند کافی نیست.";
  return `روند روزانه ${DIR_FA[t["1d"].direction]} و ۴ ساعته ${DIR_FA[t["4h"].direction]} است؛ تا هم‌جهت نشوند وارد نشو.`;
}

function trendChecks(t: Trends, side: Side | null): Check[] {
  const line = (label: string, tf: "1d" | "4h"): Check => {
    const r = t[tf];
    return { label, ok: !!r && r.direction !== "neutral", detail: r ? `${DIR_FA[r.direction]}: ${r.why}.` : "کندل کافی برای تشخیص روند نیست." };
  };
  const hour = t["1h"];
  const agrees = side && hour ? (hour.direction === "neutral" ? null : hour.direction === (side === "long" ? "up" : "down")) : null;
  const checks: Check[] = [
    line("روند روزانه", "1d"),
    line("روند ۴ ساعته", "4h"),
    { label: "هم‌جهتی روزانه و ۴ ساعته", ok: side !== null, detail: side ? `هر دو ${side === "long" ? "صعودی‌اند؛ فقط خرید (LONG)" : "نزولی‌اند؛ فقط فروش (SHORT)"} مجاز است.` : "هم‌جهت نیستند." },
  ];
  if (side) checks.push({ label: "روند ۱ ساعته (اجباری نیست)", ok: agrees, detail: hour ? `${DIR_FA[hour.direction]}: ${hour.why}.` : "کندل کافی نیست." });
  return checks;
}

/** What to do now, from everything that is closed. */
export async function runPullback(data: FuturesCandles, windows: Windows = WINDOWS, pause?: () => Promise<void>): Promise<FuturesView> {
  const candles = data["15m"];
  const n = candles.length - 1;
  const { look, trendsAt } = pullbackRule(data, windows);
  if (n < windows["15m"] - 1) {
    const { trends, side } = trendsAt((candles[n]?.time ?? 0) + TIMEFRAME_MS["15m"]);
    return { trends, side, signal: null, wait: null, note: "کندل ۱۵ دقیقه کافی نیست.", checks: trendChecks(trends, side), record: recordOf([]) };
  }
  const r = await replay(candles, windows["15m"], (i) => look(i).signal, pause);
  const { trends, side } = trendsAt(candles[n].time + TIMEFRAME_MS["15m"]);
  const now = look(n, true);
  const age = r.open ? n - r.open.index : Infinity;
  // A signal counts only while the big trends still agree with it.
  const signal = r.open && age < FRESH && r.open.signal.side === side ? r.open.signal : null;
  let note = signal ? "" : now.why;
  if (!signal && r.open && side === r.open.signal.side) {
    note = `سیگنال «${r.open.signal.title}» ${fa(age)} کندل پیش داده شده و هنوز باز است؛ برای ورود به آن دیر شده. منتظر ناحیه بعدی باش.`;
  }
  return { trends, side, signal, wait: now.wait, note, checks: signal && r.open ? look(r.open.index, true).checks : now.checks, record: recordOf(r.trades) };
}

/** View of a coin whose big trends disagree; the small timeframes are not needed for that. */
export function noTradeView(trends: Trends): FuturesView {
  return { trends, side: null, signal: null, wait: null, note: sideNote(trends), checks: trendChecks(trends, null), record: recordOf([]) };
}

/** Track record of the rule over all given 15m candles. */
export async function backtest(data: FuturesCandles, windows: Windows, from: number, pause?: () => Promise<void>): Promise<{ record: TradeRecord; trades: Trade[] }> {
  const { look } = pullbackRule(data, windows);
  const { trades } = await replay(data["15m"], from, (i) => look(i).signal, pause);
  return { record: recordOf(trades), trades };
}
