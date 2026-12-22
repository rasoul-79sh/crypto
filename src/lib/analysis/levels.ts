import type { Timeframe } from "@/lib/types";
import { atr, trueRanges } from "./indicators";
import { classicPivots } from "./pivots";
import { findFractalSwings } from "./swings";
import type {
  Candle,
  HigherTimeframe,
  LevelsResult,
  PriceZone,
  SrSensitivity,
  ZoneKind,
  ZoneScorePart,
} from "./types";

/**
 * Support / resistance zones.
 *
 * 1. CANDIDATES  Swing highs/lows after which price really moved away, plus the
 *                classic pivot points of the last completed period.
 * 2. ZONES       The densest groups of candidates (weighted by reaction) become
 *                narrow zones; neighbours are merged.
 * 3. EVIDENCE    Price is replayed candle by candle through every zone. Each visit
 *                ends as a rejection, a break (decisive close through) or nothing.
 * 4. ROLE        A zone is active only if, since the last break, price was rejected
 *                from the side it is on now. A broken level is therefore never shown
 *                until a retest confirms its new role ("flipped").
 * 5. SCORE       0..100 from seven capped criteria (see WEIGHTS). Touches alone are
 *                worth 18 at most, so they can never validate a zone by themselves,
 *                and every break cancels one touch.
 * 6. MTF         The same steps run on higher timeframes; overlapping zones confirm
 *                each other and strong higher-timeframe zones are added.
 * 7. OUTPUT      Overlaps removed, score threshold applied, nearest N per side.
 *
 * All distances are in ATRs, so the rules are the same for every coin and timeframe.
 */
export const WEIGHTS = {
  touches: 18,
  reaction: 23,
  volume: 12,
  recency: 12,
  hold: 18,
  mtf: 13,
  pivot: 4,
} as const;

const PART_NAME: Record<ZoneScorePart["id"], string> = {
  touches: "برخوردهای معتبر",
  reaction: "قدرت واکنش",
  volume: "حجم معاملات",
  recency: "تازگی",
  hold: "پایداری (نشکستن)",
  mtf: "تأیید تایم‌فریم بالاتر",
  pivot: "هم‌پوشانی Pivot",
};

interface SensitivityPreset {
  /** Candles on each side of a swing. */
  depth: number;
  /** Zones below this score are not returned. */
  minScore: number;
  /** Rejections needed (both sides together). */
  minTouches: number;
}

export const SENSITIVITY: Record<SrSensitivity, SensitivityPreset> = {
  low: { depth: 5, minScore: 68, minTouches: 3 },
  medium: { depth: 4, minScore: 55, minTouches: 2 },
  high: { depth: 3, minScore: 42, minTouches: 2 },
};

/** A visit counts as a rejection when price then moves at least this far away (ATRs). */
const MIN_REACTION = 1.5;
/** Candles after a visit in which that move has to happen. */
const REACTION_BARS = 20;
/** Staying in the zone longer than this is acceptance of the price, not a rejection. */
const MAX_VISIT_BARS = 12;
/** A close this far beyond the zone (ATRs) breaks it; smaller pokes are false breaks. */
const BREAK_BUFFER = 0.25;
/** Rejections / (rejections + breaks). Around 0.5 price simply runs back and forth through the area. */
const MIN_HOLD_RATIO = 0.6;
const RECENCY_HALF_LIFE = 150;
const VOLUME_LOOKBACK = 50;
/** Zones further away than this (ATRs) are irrelevant for the current chart. */
const MAX_DISTANCE = 20;
const MIN_HIGHER_CANDLES = 40;

const ZONE_WIDTH = 0.8;
const MIN_ZONE_HEIGHT = 0.3;
const MERGED_HEIGHT = 1.4;
const MIN_GAP = 0.4;
/** Higher-timeframe zones are trimmed to this height (ATRs of the chart's timeframe). */
const MAX_HIGHER_HEIGHT = 2.5;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

interface Seed {
  price: number;
  weight: number;
  index: number;
  pivot: string | null;
}

interface Box {
  low: number;
  high: number;
  seeds: Seed[];
}

interface Rejection {
  index: number;
  /** Side price was on: "above" = the zone acted as support. */
  side: "above" | "below";
  reaction: number;
  relVolume: number | null;
}

interface Evidence {
  rejections: Rejection[];
  breaks: number;
  /** Rejections from the current side since the last break. */
  confirmed: number;
  side: "above" | "below";
  flipped: boolean;
}

interface Series {
  candles: Candle[];
  atr: number[];
  /** Mean true range of the last 100 candles: the yardstick for zone heights and gaps. */
  unit: number;
}

function toSeries(candles: Candle[]): Series {
  const tr = trueRanges(candles).slice(-100);
  const unit = tr.length ? tr.reduce((a, b) => a + b, 0) / tr.length : 0;
  const line = atr(candles, 14).map((v) => (v > 0 ? v : unit));
  return { candles, atr: line, unit };
}

/** How far price travelled away from `edge` after candle `from`, until it came back. */
function excursion(s: Series, from: number, edge: number, side: "above" | "below"): number {
  let best = 0;
  const end = Math.min(s.candles.length - 1, from + REACTION_BARS);
  for (let i = from; i <= end; i++) {
    const c = s.candles[i];
    if (i > from && (side === "above" ? c.low < edge : c.high > edge)) break;
    best = Math.max(best, side === "above" ? c.high - edge : edge - c.low);
  }
  return best / s.atr[from];
}

/* ---------- 1. candidates ---------- */

function collectSeeds(s: Series, timeframe: Timeframe | null, depth: number): Seed[] {
  const seeds: Seed[] = [];
  for (const p of findFractalSwings(s.candles, depth)) {
    const reaction = excursion(s, p.index, p.price, p.type === "low" ? "above" : "below");
    if (reaction < MIN_REACTION) continue;
    seeds.push({ price: p.price, weight: Math.min(reaction, 5), index: p.index, pivot: null });
  }
  if (timeframe) {
    for (const p of classicPivots(s.candles, timeframe)) {
      seeds.push({ price: p.price, weight: 1, index: 0, pivot: p.label });
    }
  }
  return seeds;
}

/* ---------- 2. zones ---------- */

function buildBoxes(seeds: Seed[], unit: number): Box[] {
  const width = unit * ZONE_WIDTH;
  const pool = [...seeds].sort((a, b) => a.price - b.price);
  const boxes: Box[] = [];
  while (pool.length > 0) {
    // The window of `width` holding the most (reaction-weighted) candidates.
    let best = { start: 0, end: 0, weight: -1 };
    let end = 0;
    let weight = 0;
    for (let start = 0; start < pool.length; start++) {
      while (end < pool.length && pool[end].price - pool[start].price <= width) weight += pool[end++].weight;
      if (weight > best.weight) best = { start, end, weight };
      weight -= pool[start].weight;
    }
    const picked = pool.splice(best.start, best.end - best.start);
    boxes.push({ low: picked[0].price, high: picked[picked.length - 1].price, seeds: picked });
  }

  boxes.sort((a, b) => a.low - b.low);
  const merged: Box[] = [];
  for (const b of boxes) {
    const prev = merged[merged.length - 1];
    if (prev && b.low - prev.high < unit * MIN_GAP && b.high - prev.low <= unit * MERGED_HEIGHT) {
      prev.high = Math.max(prev.high, b.high);
      prev.seeds.push(...b.seeds);
    } else {
      merged.push(b);
    }
  }
  const min = unit * MIN_ZONE_HEIGHT;
  for (const b of merged) {
    if (b.high - b.low >= min) continue;
    const mid = (b.low + b.high) / 2;
    b.low = mid - min / 2;
    b.high = mid + min / 2;
  }
  return merged;
}

/* ---------- 3 + 4. replay price through the zone ---------- */

function gatherEvidence(s: Series, box: Box): Evidence | null {
  const { candles } = s;
  const n = candles.length;
  const intersects = (c: Candle) => c.low <= box.high && c.high >= box.low;

  // Start just before price first arrived at the zone's earliest swing.
  // (A zone made of a pivot alone has no swing: replay all of the history.)
  const swings = box.seeds.filter((p) => !p.pivot);
  let start = swings.length ? Math.min(...swings.map((p) => p.index)) : 0;
  while (start > 0 && intersects(candles[start])) start--;
  if (intersects(candles[start])) {
    while (start < n && intersects(candles[start])) start++;
    if (start >= n) return null;
  }

  let side: Evidence["side"] = candles[start].low > box.high ? "above" : "below";
  const rejections: Rejection[] = [];
  let breaks = 0;
  let confirmed = 0;
  let visitStart = -1;

  const endVisit = (last: number) => {
    if (visitStart < 0) return;
    const from = visitStart;
    visitStart = -1;
    if (last - from + 1 > MAX_VISIT_BARS) return;
    const reaction = excursion(s, last, side === "above" ? box.high : box.low, side);
    if (reaction < MIN_REACTION) return;
    rejections.push({ index: last, side, reaction, relVolume: relativeVolume(candles, from, last) });
    confirmed++;
  };
  const breakThrough = () => {
    side = side === "above" ? "below" : "above";
    breaks++;
    confirmed = 0;
    visitStart = -1;
  };

  for (let i = start + 1; i < n; i++) {
    const c = candles[i];
    const buffer = s.atr[i] * BREAK_BUFFER;
    const through = side === "above" ? c.close < box.low - buffer : c.close > box.high + buffer;
    if (through) {
      breakThrough();
    } else if (intersects(c)) {
      if (visitStart < 0) visitStart = i;
    } else if (c.low > box.high !== (side === "above")) {
      breakThrough(); // drifted out of the other side without a decisive candle
    } else {
      endVisit(i - 1);
    }
  }

  const flipped = confirmed > 0 && breaks > 0 && rejections.some((r) => r.side !== side);
  return { rejections, breaks, confirmed, side, flipped };
}

/** Highest volume of the visit compared with the average of the candles before it. */
function relativeVolume(candles: Candle[], from: number, to: number): number | null {
  const before = candles.slice(Math.max(0, from - VOLUME_LOOKBACK), from);
  const avg = before.reduce((a, c) => a + c.volume, 0) / before.length;
  if (before.length < 10 || !(avg > 0)) return null;
  return Math.max(...candles.slice(from, to + 1).map((c) => c.volume)) / avg;
}

/* ---------- 5. score ---------- */

const holdRatio = (ev: Evidence) => ev.rejections.length / (ev.rejections.length + ev.breaks);

type Points = Partial<Record<ZoneScorePart["id"], number>>;

interface Zone {
  low: number;
  high: number;
  kind: ZoneKind;
  points: Points;
  swingCount: number;
  evidence: Evidence;
  avgReaction: number;
  relVolume: number | null;
  pivot: string | null;
  startTime: number;
  lastTouchTime: number;
  timeframes: string[];
}

function scoreZone(s: Series, box: Box, ev: Evidence, label: string): Zone {
  const { rejections } = ev;
  const last = s.candles.length - 1;
  const freshness = (r: Rejection) => 0.5 ** ((last - r.index) / RECENCY_HALF_LIFE);

  // Recent reactions say more about today than old ones.
  const wSum = rejections.reduce((a, r) => a + freshness(r), 0);
  const avgReaction = rejections.reduce((a, r) => a + Math.min(r.reaction, 6) * freshness(r), 0) / wSum;
  const vols = rejections.map((r) => r.relVolume).filter((v): v is number => v !== null);
  const relVolume = vols.length ? vols.reduce((a, b) => a + b, 0) / vols.length : null;
  const newest = rejections[rejections.length - 1];
  const pivot = box.seeds.find((p) => p.pivot)?.pivot ?? null;

  const points: Points = {
    touches: WEIGHTS.touches * (1 - Math.exp(-(rejections.length - ev.breaks) / 2)), // net 1→7, 2→11, 3→14, 5→17
    reaction: WEIGHTS.reaction * clamp01((avgReaction - 1) / 3),
    recency: WEIGHTS.recency * freshness(newest),
    hold: WEIGHTS.hold * clamp01((holdRatio(ev) - 0.5) / 0.5),
    pivot: pivot ? WEIGHTS.pivot : 0,
  };
  // Left out (not zero) when Toobit gave no volume; the rest is rescaled in `total`.
  if (relVolume !== null) points.volume = WEIGHTS.volume * clamp01((relVolume - 0.8) / 1.7);

  return {
    low: box.low,
    high: box.high,
    kind: ev.side === "above" ? "support" : "resistance",
    points,
    swingCount: new Set(box.seeds.filter((p) => !p.pivot).map((p) => p.index)).size,
    evidence: ev,
    avgReaction,
    relVolume,
    pivot,
    startTime: s.candles[rejections[0].index].time,
    lastTouchTime: s.candles[newest.index].time,
    timeframes: [label],
  };
}

/** Sum of points, rescaled to 0..100 over the criteria that could be measured. */
function total(points: Points): number {
  let sum = 0;
  let max = 0;
  for (const [id, p] of Object.entries(points) as [ZoneScorePart["id"], number][]) {
    sum += p;
    max += WEIGHTS[id];
  }
  return max > 0 ? (100 * sum) / max : 0;
}

function toParts(points: Points): ZoneScorePart[] {
  const ids = (Object.keys(WEIGHTS) as ZoneScorePart["id"][]).filter((id) => points[id] !== undefined);
  const scale = 100 / ids.reduce((a, id) => a + WEIGHTS[id], 0);
  return ids.map((id) => ({
    id,
    name: PART_NAME[id],
    points: Number((points[id]! * scale).toFixed(1)),
    max: Number((WEIGHTS[id] * scale).toFixed(1)),
  }));
}

/** Steps 1–5 on one timeframe: every active zone, whatever its score. */
function zonesOf(s: Series, timeframe: Timeframe | null, label: string, preset: SensitivityPreset): Zone[] {
  if (!(s.unit > 0)) return [];
  const out: Zone[] = [];
  for (const box of buildBoxes(collectSeeds(s, timeframe, preset.depth), s.unit)) {
    const ev = gatherEvidence(s, box);
    if (!ev || ev.confirmed === 0) continue; // broken and not retested, or never respected
    if (ev.rejections.length < preset.minTouches) continue;
    if (holdRatio(ev) < MIN_HOLD_RATIO) continue; // price ignores this area
    out.push(scoreZone(s, box, ev, label));
  }
  return out;
}

/* ---------- 6. higher timeframes ---------- */

function applyHigher(zones: Zone[], base: Series, higher: HigherTimeframe[], preset: SensitivityPreset): Zone[] {
  const usable = higher.filter((h) => h.candles.length >= MIN_HIGHER_CANDLES);
  if (usable.length === 0) return zones;
  const lastClose = base.candles[base.candles.length - 1].close;
  const buffer = base.unit * BREAK_BUFFER;
  const maxHeight = base.unit * MAX_HIGHER_HEIGHT;
  const result: Zone[] = zones.map((z) => ({ ...z, points: { ...z.points, mtf: 0 } }));
  const baseCount = result.length;

  for (const h of usable) {
    for (const hz of zonesOf(toSeries(h.candles), null, h.label, preset)) {
      // The chart's own candles are newer: drop what they have broken since.
      const broken = hz.kind === "support" ? lastClose < hz.low - buffer : lastClose > hz.high + buffer;
      if (broken) continue;
      const bonus = (WEIGHTS.mtf * total(hz.points)) / 100;
      const matches = result.filter(
        (z) => z.kind === hz.kind && z.low <= hz.high + buffer && z.high >= hz.low - buffer,
      );
      for (const z of matches) {
        z.points.mtf = Math.min(WEIGHTS.mtf, z.points.mtf! + bonus);
        if (!z.timeframes.includes(h.label)) z.timeframes = [...z.timeframes, h.label];
      }
      if (matches.length > 0) continue;
      if (hz.high - hz.low > maxHeight) {
        // Keep the side price reacts to first.
        if (hz.kind === "support") hz.low = hz.high - maxHeight;
        else hz.high = hz.low + maxHeight;
      }
      result.push({ ...hz, points: { ...hz.points, mtf: bonus } });
    }
  }
  // Standalone higher-timeframe zones only qualify when they are strong on their own.
  return result.filter((z, i) => i < baseCount || total(z.points) >= preset.minScore);
}

/* ---------- 7. output ---------- */

export interface LevelOptions {
  sensitivity: SrSensitivity;
  maxPerSide: number;
  higher: HigherTimeframe[];
}

export function detectLevels(candles: Candle[], timeframe: Timeframe, opts: LevelOptions): LevelsResult {
  const preset = SENSITIVITY[opts.sensitivity];
  if (candles.length < preset.depth * 2 + 1) return { supports: [], resistances: [] };
  const s = toSeries(candles);
  const last = candles[candles.length - 1];
  const zones = applyHigher(zonesOf(s, timeframe, timeframe, preset), s, opts.higher, preset);

  const strong = zones
    .map((z) => ({ z, score: total(z.points) }))
    .filter(({ z, score }) => score >= preset.minScore && distance(z, last.close) <= s.unit * MAX_DISTANCE)
    .sort((a, b) => b.score - a.score);

  // Strongest first; anything overlapping or almost touching a stronger zone is a duplicate.
  const kept: typeof strong = [];
  for (const item of strong) {
    const gap = s.unit * MIN_GAP;
    if (kept.every((k) => item.z.low > k.z.high + gap || item.z.high < k.z.low - gap)) kept.push(item);
  }

  const out = kept
    .map(({ z, score }) => toPriceZone(z, score, last.close))
    .sort((a, b) => a.distancePercent - b.distancePercent || b.strength - a.strength);
  return {
    supports: out.filter((z) => z.kind === "support").slice(0, opts.maxPerSide),
    resistances: out.filter((z) => z.kind === "resistance").slice(0, opts.maxPerSide),
  };
}

function distance(z: { low: number; high: number }, price: number): number {
  if (price > z.high) return price - z.high;
  if (price < z.low) return z.low - price;
  return 0;
}

function toPriceZone(z: Zone, score: number, lastClose: number): PriceZone {
  return {
    id: `${z.kind}-${z.low.toPrecision(8)}-${z.high.toPrecision(8)}`,
    kind: z.kind,
    low: z.low,
    high: z.high,
    center: (z.low + z.high) / 2,
    swingCount: z.swingCount,
    touches: z.evidence.rejections.length,
    breaks: z.evidence.breaks,
    strength: Math.round(score),
    scoreParts: toParts(z.points),
    avgReactionAtr: Number(z.avgReaction.toFixed(2)),
    relativeVolume: z.relVolume === null ? null : Number(z.relVolume.toFixed(2)),
    flipped: z.evidence.flipped,
    testing: distance(z, lastClose) === 0,
    timeframes: z.timeframes,
    pivotLabel: z.pivot,
    startTime: z.startTime,
    lastTouchTime: z.lastTouchTime,
    distancePercent: Number(((distance(z, lastClose) / lastClose) * 100).toFixed(3)),
  };
}

