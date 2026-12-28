import { detectLevels } from "@/lib/analysis/levels";
import type { PriceZone } from "@/lib/analysis/types";
import { closedCount } from "@/lib/signal/engine";
import { TIMEFRAME_MS, type Candle, type Timeframe } from "@/lib/types";
import { readStructure, trendAt, type Structure, type TrendReading } from "./structure";
import { addRecords, FRESH, replay, strengthOf, toResult } from "./trade";
import { NO_RECORD, type Alignment, type Check, type FuturesSignal, type MtfView, type RuleResult, type Zone } from "./types";

/**
 * Strategy 2: daily and 4h structure must point the same way; entries on 1h or 15m at a
 * support (long) / resistance (short), only after price has turned there on a closed candle.
 */

export type EntryTf = "1h" | "15m";
const ENTRY_TFS: readonly EntryTf[] = ["1h", "15m"] as const;
export const MIN_RR = 2;
const BIG_SWING = 2.5;
const SMALL_SWING = 1.5;
/** Closed candles needed on the daily and 4h charts. */
export const MIN_BIG = 60;
const WINDOW = 350;
const TF_FA: Record<Timeframe, string> = { "15m": "۱۵ دقیقه", "1h": "۱ ساعته", "4h": "۴ ساعته", "1d": "روزانه" };
const DIR_FA = { up: "صعودی", down: "نزولی", neutral: "بدون روند (Sideways)" } as const;
const fa = (n: number, digits = 0) => n.toLocaleString("fa-IR", { maximumFractionDigits: digits });

export interface MtfData {
  d1: Candle[];
  h4: Candle[];
  /** Left out when the big trends do not agree: no entry is looked for then. */
  h1?: Candle[];
  m15?: Candle[];
}

interface Levels {
  supports: Zone[];
  resistances: Zone[];
}

const zone = (tf: Timeframe) => (z: PriceZone): Zone => ({ low: z.low, high: z.high, score: z.strength, timeframe: tf });

/** Zones of one timeframe from candles closed by then; remembered per candle count. */
function levelReader(candles: Candle[], tf: Timeframe) {
  const memo = new Map<number, Levels>();
  return (count: number): Levels => {
    let v = memo.get(count);
    if (!v) {
      const l = detectLevels(candles.slice(Math.max(0, count - WINDOW), count), tf, { sensitivity: "medium", maxPerSide: 6, higher: [] });
      v = { supports: l.supports.map(zone(tf)), resistances: l.resistances.map(zone(tf)) };
      memo.set(count, v);
    }
    return v;
  };
}

const alignmentOf = (d: TrendReading | null, h: TrendReading | null): Alignment =>
  d?.direction === "up" && h?.direction === "up" ? "long" : d?.direction === "down" && h?.direction === "down" ? "short" : null;

export function bigTrends(data: Pick<MtfData, "d1" | "h4">) {
  const sd = readStructure(data.d1, BIG_SWING);
  const sh = readStructure(data.h4, BIG_SWING);
  const read = (s: Structure, count: number) => (count < MIN_BIG ? null : trendAt(s, count - 1));
  return {
    h4Structure: sh,
    /** As known at time `now` (ms). */
    at(now: number) {
      const h4Count = closedCount(data.h4, TIMEFRAME_MS["4h"], now);
      const daily = read(sd, closedCount(data.d1, TIMEFRAME_MS["1d"], now));
      const h4 = read(sh, h4Count);
      return { daily, h4, h4Count, aligned: alignmentOf(daily, h4) };
    },
  };
}
export type BigTrends = ReturnType<typeof bigTrends>;

interface Look {
  signal: FuturesSignal | null;
  checks: Check[];
}

function entryRule(data: MtfData, big: BigTrends, tf: EntryTf, zones4h: (count: number) => Levels) {
  const candles = (tf === "1h" ? data.h1 : data.m15)!;
  const step = TIMEFRAME_MS[tf];
  const s = readStructure(candles, SMALL_SWING);
  const own = levelReader(candles, tf);
  const hourly = tf === "15m" ? levelReader(data.h1!, "1h") : null;

  /** `full`: report every check, also when the candle does not confirm. */
  return (i: number, full = false): Look => {
    const checks: Check[] = [];
    const now = candles[i].time + step;
    const t = big.at(now);
    if (!t.aligned) return { signal: null, checks };
    const d = t.aligned === "long" ? 1 : -1;
    const long = d > 0;
    const c = candles[i];
    const p = candles[i - 1];
    const unit = s.atr[i];

    // Confirmation first: it is cheap and rules out most candles.
    const range = c.high - c.low;
    const body = d * (c.close - c.open);
    const strong = body > 0 && body >= 0.5 * range && d * (c.close - (long ? p.high : p.low)) > 0;
    const tail = long ? Math.min(c.open, c.close) - c.low : c.high - Math.max(c.open, c.close);
    const pin = range >= 0.7 * unit && tail >= 0.6 * range && d * (c.close - (c.high + c.low) / 2) > 0;
    const turned = s.breakAt[i]?.dir === d;
    const confirmed = strong || pin || turned;
    if (!confirmed && !full) return { signal: null, checks };

    const lists: Levels[] = [zones4h(t.h4Count)];
    if (hourly) lists.push(hourly(closedCount(data.h1!, TIMEFRAME_MS["1h"], now)));
    lists.push(own(i + 1));
    const base = lists.flatMap((l) => (long ? l.supports : l.resistances));
    const walls = lists.flatMap((l) => (long ? l.resistances : l.supports));

    const recent = candles.slice(Math.max(0, i - 2), i + 1);
    const tip = long ? Math.min(...recent.map((x) => x.low)) : Math.max(...recent.map((x) => x.high));
    const near = (z: Zone) => (long ? z.high : z.low); // edge price meets first
    const far = (z: Zone) => (long ? z.low : z.high);
    const touched = base
      .filter((z) => d * (tip - near(z)) <= 0.4 * unit && d * (c.close - far(z)) > 0)
      .sort((a, b) => Number(b.timeframe === "4h") - Number(a.timeframe === "4h") || b.score - a.score);
    const at = touched[0] ?? null;
    const place = long ? "حمایت" : "مقاومت";
    checks.push({
      label: `رسیدن به ${place}`,
      ok: !!at,
      detail: at ? `قیمت به ${place} ${TF_FA[at.timeframe]} با امتیاز ${fa(at.score)} رسیده است.` : `قیمت در ${TF_FA[tf]} نزدیک هیچ ${place} معتبری نیست.`,
    });
    if (!at) {
      checks.push({ label: "واکنش قیمت", ok: null, detail: "هنوز بررسی نمی‌شود." }, { label: "تأیید برگشت", ok: null, detail: "هنوز بررسی نمی‌شود." }, { label: "سود به ضرر", ok: null, detail: "هنوز بررسی نمی‌شود." });
      return { signal: null, checks };
    }

    const left = d * (c.close - near(at));
    const reacted = d * (c.close - tip) >= 0.6 * unit && d * (c.close - (at.low + at.high) / 2) > 0;
    const chased = left > 2 * unit;
    checks.push({
      label: "واکنش قیمت",
      ok: reacted && !chased,
      detail: chased ? `قیمت از ${place} دور شده و برای ورود دیر است.` : reacted ? `قیمت از ${place} ${long ? "بالا" : "پایین"} آمده است.` : `هنوز واکنش ${long ? "صعودی" : "نزولی"} کافی دیده نمی‌شود.`,
    });
    const how = turned ? `شکست ساختار کوتاه‌مدت به سمت ${long ? "بالا" : "پایین"}` : pin ? `پین‌بار ${long ? "صعودی" : "نزولی"}` : `کندل ${long ? "صعودی" : "نزولی"} قوی`;
    checks.push({ label: "تأیید برگشت", ok: confirmed, detail: confirmed ? `${how} روی کندل بسته‌شده.` : `کندل ${long ? "صعودی" : "نزولی"} قوی یا شکست ساختار کوتاه‌مدت هنوز نیامده است.` });

    // Stop behind the zone (and the last wick) plus room for normal noise.
    const entry = c.close;
    const behind = long ? Math.min(far(at), tip) : Math.max(far(at), tip);
    const risk = Math.max(d * (entry - behind) + 0.35 * unit, unit);
    const stop = entry - d * risk;
    const target = nextWall(entry, d, walls, big.h4Structure, t.h4Count);
    const rr = target ? (d * (target.price - entry)) / risk : 0;
    const roomy = target !== null && rr >= MIN_RR && stop > 0;
    checks.push({
      label: "سود به ضرر",
      ok: roomy,
      detail: !target
        ? `${long ? "مقاومت" : "حمایت"} معتبر بعدی برای حد سود پیدا نشد.`
        : `تا ${target.name}، سود ${fa(Math.max(0, rr), 1)} برابر ضرر است${roomy ? "" : `؛ حداقل ${fa(MIN_RR)} لازم است`}.`,
    });
    if (!confirmed || !reacted || chased || !roomy) return { signal: null, checks };

    const vols = candles.slice(Math.max(0, i - 20), i).map((x) => x.volume);
    const avg = vols.reduce((a, b) => a + b, 0) / vols.length;
    const rel = avg > 0 ? c.volume / avg : 1;
    const frames = new Set(touched.map((z) => z.timeframe));
    const score = strengthOf([
      [`اعتبار ${place}`, at.score / 100, 30],
      ["ناحیه ۴ ساعته", at.timeframe === "4h" ? 1 : 0, 15],
      ["هم‌پوشانی تایم‌فریم‌ها", (frames.size - 1) / 1, 15],
      ["قدرت تأیید", (Number(turned) + Number(strong) + Number(pin)) / 2, 20],
      ["حجم", (rel - 0.8) / 1.2, 10],
      ["سود به ضرر", (rr - 1) / 3, 10],
    ]);
    return {
      checks,
      signal: {
        side: long ? "long" : "short",
        timeframe: tf,
        time: c.time,
        entry,
        stop,
        target: target.price,
        rr,
        limit: entry + d * 0.1 * risk,
        ...score,
        title: `برگشت از ${place} ${TF_FA[at.timeframe]}`,
        reasons: [
          `روند روزانه و ۴ ساعته هر دو ${long ? "صعودی" : "نزولی"} است.`,
          `قیمت به ${place} ${TF_FA[at.timeframe]} با امتیاز ${fa(at.score)} رسید و برگشت.`,
          `تأیید: ${how} در ${TF_FA[tf]}.`,
          `حد سود روی ${target.name} و حد ضرر پشت ${place} است.`,
        ],
        level: { low: at.low, high: at.high, name: `${place} ${TF_FA[at.timeframe]}` },
      },
    };
  };
}

/** Next valid zone in the way, or the nearest unbroken 4h swing when there is no zone. */
function nextWall(entry: number, d: 1 | -1, walls: Zone[], h4: Structure, h4Count: number): { price: number; name: string } | null {
  const kind = d > 0 ? "مقاومت" : "حمایت";
  const ahead = walls
    .filter((z) => d * ((d > 0 ? z.high : z.low) - entry) > 0)
    .map((z) => ({ price: d > 0 ? z.low : z.high, name: `${kind} ${TF_FA[z.timeframe]}` }));
  const swings = h4.pivots
    .slice(0, h4.known[h4Count - 1] ?? 0)
    .slice(-20)
    .filter((p) => p.type === (d > 0 ? "high" : "low") && d * (p.price - entry) > 0 && (p.brokenAt === null || p.brokenAt >= h4Count))
    .map((p) => ({ price: p.price, name: `${d > 0 ? "سقف" : "کف"} قبلی ۴ ساعته` }));
  const pool = ahead.length > 0 ? ahead : swings;
  return pool.length ? pool.reduce((a, b) => (d * (b.price - a.price) < 0 ? b : a)) : null;
}

export async function runMtf(data: MtfData, now: number, big: BigTrends = bigTrends(data), pause?: () => Promise<void>): Promise<{ view: MtfView; rule: RuleResult }> {
  const t = big.at(now);
  const zones4h = levelReader(data.h4, "4h");
  const levels: Levels[] = t.h4Count > 0 ? [zones4h(t.h4Count)] : [];
  const checks: Check[] = [
    { label: "روند روزانه", ok: t.daily ? t.daily.direction !== "neutral" : false, detail: t.daily ? `${DIR_FA[t.daily.direction]}: ${t.daily.why}.` : "کندل یا سقف و کف کافی برای تشخیص روند نیست." },
    { label: "روند ۴ ساعته", ok: t.h4 ? t.h4.direction !== "neutral" : false, detail: t.h4 ? `${DIR_FA[t.h4.direction]}: ${t.h4.why}.` : "کندل یا سقف و کف کافی برای تشخیص روند نیست." },
    {
      label: "هم‌جهتی دو روند",
      ok: t.aligned !== null,
      detail: t.aligned ? `هر دو ${t.aligned === "long" ? "صعودی‌اند؛ فقط LONG مجاز است" : "نزولی‌اند؛ فقط SHORT مجاز است"}.` : "هم‌جهت نیستند؛ هیچ سیگنالی داده نمی‌شود.",
    },
  ];
  const view: MtfView = {
    daily: t.daily?.direction ?? null,
    h4: t.h4?.direction ?? null,
    dailyWhy: t.daily?.why ?? "داده کافی نیست",
    h4Why: t.h4?.why ?? "داده کافی نیست",
    aligned: t.aligned,
    supports: [],
    resistances: [],
    checks,
  };
  let rule: RuleResult = { signal: null, note: t.aligned ? "" : checks.find((c) => !c.ok)!.detail, record: NO_RECORD };

  if (data.h1 && data.m15) {
    const notes: string[] = [];
    let looked: Check[] | null = null;
    for (const tf of ENTRY_TFS) {
      const candles = tf === "1h" ? data.h1 : data.m15;
      const last = candles.length - 1;
      if (last < 60) {
        notes.push(`برای ${TF_FA[tf]} کندل کافی نیست.`);
        continue;
      }
      levels.push(levelReader(candles, tf)(candles.length));
      const look = entryRule(data, big, tf, zones4h);
      const r = toResult(await replay(candles, 60, (i) => look(i).signal, pause), last, "");
      const record = addRecords(rule.record, r.record);
      // A signal stays valid only while both big trends still agree with it.
      const sig = r.signal && r.signal.side === t.aligned ? r.signal : null;
      const better = sig && (!rule.signal || sig.strength > rule.signal.strength);
      rule = { ...rule, record, signal: better ? sig : rule.signal };
      if (t.aligned) {
        const seen = look(sig ? last - candlesSince(candles, sig.time) : last, true).checks;
        if (!looked || better) looked = seen.map((c) => ({ ...c, label: `${c.label} (${TF_FA[tf]})` }));
        const fail = seen.find((c) => c.ok === false);
        if (r.note) notes.push(r.note);
        else if (!sig && fail) notes.push(`${TF_FA[tf]}: ${fail.detail}`);
      }
    }
    if (looked) checks.push(...looked);
    if (!rule.signal && t.aligned) rule.note = notes.join(" ") || "الان نقطه ورود تأییدشده‌ای نیست.";
  }

  // Everything still valid around the last price, nearest first.
  const price = (data.m15 ?? data.h1 ?? data.h4).at(-1)?.close ?? Number.NaN;
  view.supports = tidy(levels.flatMap((l) => l.supports).filter((z) => z.low <= price), price);
  view.resistances = tidy(levels.flatMap((l) => l.resistances).filter((z) => z.high >= price), price);
  return { view, rule };
}

const candlesSince = (candles: Candle[], time: number) => {
  for (let k = 0; k <= FRESH; k++) if (candles[candles.length - 1 - k]?.time === time) return k;
  return 0;
};

/** Overlapping zones of different timeframes: the 4h one, then the stronger one, is kept. */
function tidy(zones: Zone[], price: number): Zone[] {
  const gap = (z: Zone) => (price < z.low ? z.low - price : price > z.high ? price - z.high : 0);
  const kept: Zone[] = [];
  for (const z of [...zones].sort((a, b) => Number(b.timeframe === "4h") - Number(a.timeframe === "4h") || b.score - a.score)) {
    if (kept.every((k) => z.low > k.high || z.high < k.low)) kept.push(z);
  }
  return kept.sort((a, b) => gap(a) - gap(b)).slice(0, 5);
}
