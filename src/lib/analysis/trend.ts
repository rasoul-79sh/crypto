import type {
  Candle,
  LabeledSwing,
  StructureLabel,
  SwingPoint,
  TrendDirection,
  TrendLine,
  TrendResult,
} from "./types";

type Cmp = "higher" | "lower" | "equal";

function compare(a: number, b: number, tolerance: number): Cmp {
  const d = b - a;
  if (d > tolerance) return "higher";
  if (d < -tolerance) return "lower";
  return "equal";
}

/** Tags each pivot HH/LH/EH (highs) or HL/LL/EL (lows) against the previous pivot of the same type. */
export function labelSwings(pivots: SwingPoint[], tolerance: number): LabeledSwing[] {
  let prevHigh: SwingPoint | null = null;
  let prevLow: SwingPoint | null = null;
  return pivots.map((p) => {
    let label: StructureLabel | null = null;
    if (p.type === "high") {
      if (prevHigh) {
        const c = compare(prevHigh.price, p.price, tolerance);
        label = c === "higher" ? "HH" : c === "lower" ? "LH" : "EH";
      }
      prevHigh = p;
    } else {
      if (prevLow) {
        const c = compare(prevLow.price, p.price, tolerance);
        label = c === "higher" ? "HL" : c === "lower" ? "LL" : "EL";
      }
      prevLow = p;
    }
    return { ...p, label };
  });
}

/**
 * Finds the best trend line for the given direction.
 *
 * Candidates are pairs of recent pivots (swing lows rising for an uptrend,
 * swing highs falling for a downtrend). A candidate is valid only if no
 * closed candle after the first anchor closed through the line by more than
 * `tolerance`. Among valid candidates we prefer more touches, then the most
 * recent second anchor.
 */
export function findTrendLine(
  candles: Candle[],
  pivots: SwingPoint[],
  direction: "up" | "down",
  tolerance: number,
  extendToTime: number,
): TrendLine | null {
  const anchors = pivots.filter((p) => p.type === (direction === "up" ? "low" : "high")).slice(-5);
  if (anchors.length < 2) return null;

  type Candidate = { a: SwingPoint; b: SwingPoint; touches: number };
  let best: Candidate | null = null;

  for (let i = 0; i < anchors.length - 1; i++) {
    for (let j = i + 1; j < anchors.length; j++) {
      const a = anchors[i];
      const b = anchors[j];
      if (direction === "up" ? b.price <= a.price : b.price >= a.price) continue;
      const slope = (b.price - a.price) / (b.index - a.index);
      const lineAt = (idx: number) => a.price + slope * (idx - a.index);

      let valid = true;
      let touches = 0;
      let inTouch = false;
      for (let k = a.index; k < candles.length; k++) {
        const y = lineAt(k);
        const c = candles[k];
        const broken = direction === "up" ? c.close < y - tolerance : c.close > y + tolerance;
        if (broken) {
          valid = false;
          break;
        }
        const wick = direction === "up" ? c.low : c.high;
        const touching = Math.abs(wick - y) <= tolerance;
        if (touching && !inTouch) touches++;
        inTouch = touching;
      }
      if (!valid) continue;
      if (
        !best ||
        touches > best.touches ||
        (touches === best.touches && b.index > best.b.index)
      ) {
        best = { a, b, touches };
      }
    }
  }

  const build = (a: SwingPoint, b: SwingPoint, touches: number, validated: boolean): TrendLine => {
    const slopePerMs = (b.price - a.price) / (b.time - a.time);
    return {
      direction,
      from: { time: a.time, price: a.price },
      to: { time: b.time, price: b.price },
      extendedTo: { time: extendToTime, price: a.price + slopePerMs * (extendToTime - a.time) },
      touches,
      validated,
    };
  };

  if (best) return build(best.a, best.b, best.touches, true);

  // Fallback: the two most recent anchors if they still slope the right way.
  const a = anchors[anchors.length - 2];
  const b = anchors[anchors.length - 1];
  const slopeOk = direction === "up" ? b.price > a.price : b.price < a.price;
  return slopeOk ? build(a, b, 2, false) : null;
}

/**
 * Determines the trend purely from market structure.
 *
 * - Needs at least two confirmed swing highs AND two confirmed swing lows.
 * - Uptrend: the latest swing high is a Higher High and the latest swing low
 *   is a Higher Low, and price has not closed below the last swing low.
 * - Downtrend: Lower High + Lower Low, and price has not closed above the
 *   last swing high.
 * - Anything else (mixed structure, equal highs/lows, or a break of
 *   structure) is Neutral.
 */
export function detectTrend(
  candles: Candle[],
  pivots: SwingPoint[],
  tolerance: number,
  stepMs: number,
): TrendResult {
  const swings = labelSwings(pivots, tolerance);
  const highs = swings.filter((s) => s.type === "high");
  const lows = swings.filter((s) => s.type === "low");
  const lastSwingHigh = highs[highs.length - 1] ?? null;
  const lastSwingLow = lows[lows.length - 1] ?? null;
  const lastClose = candles[candles.length - 1]?.close ?? Number.NaN;
  const extendTo = (candles[candles.length - 1]?.time ?? 0) + stepMs;

  const base = { swings, lastSwingHigh, lastSwingLow };

  if (highs.length < 2 || lows.length < 2) {
    return {
      ...base,
      direction: "neutral",
      strength: 0,
      reason: "نقاط سوئینگ معتبر کافی برای تعیین ساختار وجود ندارد.",
      trendLine: null,
    };
  }

  // Up to the last 3 comparisons for each side; recent ones weigh more.
  const recentHighLabels = highs.slice(-4).map((h) => h.label).filter(Boolean) as StructureLabel[];
  const recentLowLabels = lows.slice(-4).map((l) => l.label).filter(Boolean) as StructureLabel[];
  const latestHigh = recentHighLabels[recentHighLabels.length - 1];
  const latestLow = recentLowLabels[recentLowLabels.length - 1];

  const score = (labels: StructureLabel[], bullish: StructureLabel, bearish: StructureLabel) => {
    let s = 0;
    let total = 0;
    labels.forEach((l, i) => {
      const w = i === labels.length - 1 ? 2 : 1;
      total += w;
      if (l === bullish) s += w;
      else if (l === bearish) s -= w;
    });
    return { s, total };
  };
  const hs = score(recentHighLabels, "HH", "LH");
  const ls = score(recentLowLabels, "HL", "LL");
  const total = hs.total + ls.total || 1;

  let direction: TrendDirection = "neutral";
  let reason = "";

  if (latestHigh === "HH" && latestLow === "HL") {
    if (lastSwingLow && lastClose < lastSwingLow.price) {
      reason = "ساختار صعودی بود اما قیمت زیر آخرین کف معتبر بسته شد (شکست ساختار).";
    } else {
      direction = "up";
      reason = "آخرین سقف بالاتر (HH) و آخرین کف بالاتر (HL) ثبت شده است.";
    }
  } else if (latestHigh === "LH" && latestLow === "LL") {
    if (lastSwingHigh && lastClose > lastSwingHigh.price) {
      reason = "ساختار نزولی بود اما قیمت بالای آخرین سقف معتبر بسته شد (شکست ساختار).";
    } else {
      direction = "down";
      reason = "آخرین سقف پایین‌تر (LH) و آخرین کف پایین‌تر (LL) ثبت شده است.";
    }
  } else {
    reason = `ساختار نامشخص: آخرین سقف ${latestHigh ?? "-"} و آخرین کف ${latestLow ?? "-"}.`;
  }

  const agreement =
    direction === "up"
      ? Math.max(0, hs.s + ls.s) / total
      : direction === "down"
        ? Math.max(0, -(hs.s + ls.s)) / total
        : 0;

  const trendLine =
    direction === "neutral"
      ? null
      : findTrendLine(candles, pivots, direction, tolerance, extendTo);

  return { ...base, direction, strength: Number(agreement.toFixed(2)), reason, trendLine };
}
