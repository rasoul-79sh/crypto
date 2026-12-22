import { adx, ema, linearRegression } from "./indicators";
import type {
  Candle,
  LabeledSwing,
  StructureLabel,
  SwingPoint,
  TrendDirection,
  TrendLine,
  TrendResult,
  TrendSignal,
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

const fmt = (v: number, digits = 0) =>
  Number.isFinite(v) ? v.toLocaleString("fa-IR", { maximumFractionDigits: digits, minimumFractionDigits: digits }) : "—";

/** Signal 1 (weight 2): market structure — higher highs + higher lows, or lower highs + lower lows. */
function structureSignal(
  swings: LabeledSwing[],
  lastClose: number,
): { signal: TrendSignal; agreement: number } {
  const name = "ساختار بازار (سقف و کف‌ها)";
  const highs = swings.filter((s) => s.type === "high");
  const lows = swings.filter((s) => s.type === "low");
  if (highs.length < 2 || lows.length < 2) {
    return {
      signal: { id: "structure", name, vote: 0, weight: 2, detail: "سقف و کف معتبر کافی در این بازه نیست." },
      agreement: 0,
    };
  }
  const lastSwingHigh = highs[highs.length - 1];
  const lastSwingLow = lows[lows.length - 1];
  const highLabels = highs.slice(-4).map((h) => h.label).filter(Boolean) as StructureLabel[];
  const lowLabels = lows.slice(-4).map((l) => l.label).filter(Boolean) as StructureLabel[];
  const latestHigh = highLabels[highLabels.length - 1];
  const latestLow = lowLabels[lowLabels.length - 1];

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
  const hs = score(highLabels, "HH", "LH");
  const ls = score(lowLabels, "HL", "LL");
  const total = hs.total + ls.total || 1;
  const agreement = (hs.s + ls.s) / total;

  if (latestHigh === "HH" && latestLow === "HL") {
    if (lastClose < lastSwingLow.price) {
      return {
        signal: { id: "structure", name, vote: 0, weight: 2, detail: "صعودی بود اما قیمت زیر آخرین کف بسته شد (شکست ساختار)." },
        agreement: 0,
      };
    }
    return {
      signal: { id: "structure", name, vote: 1, weight: 2, detail: "آخرین سقف بالاتر (HH) و آخرین کف بالاتر (HL)." },
      agreement,
    };
  }
  if (latestHigh === "LH" && latestLow === "LL") {
    if (lastClose > lastSwingHigh.price) {
      return {
        signal: { id: "structure", name, vote: 0, weight: 2, detail: "نزولی بود اما قیمت بالای آخرین سقف بسته شد (شکست ساختار)." },
        agreement: 0,
      };
    }
    return {
      signal: { id: "structure", name, vote: -1, weight: 2, detail: "آخرین سقف پایین‌تر (LH) و آخرین کف پایین‌تر (LL)." },
      agreement: -agreement,
    };
  }
  return {
    signal: {
      id: "structure",
      name,
      vote: 0,
      weight: 2,
      detail: `نامشخص: آخرین سقف ${latestHigh ?? "-"} و آخرین کف ${latestLow ?? "-"}.`,
    },
    agreement: 0,
  };
}

/** Signal 2: moving averages — close above EMA20 above EMA50, with EMA50 rising (mirror for down). */
function emaSignal(closes: number[]): TrendSignal {
  const name = "میانگین‌های متحرک (EMA20 و EMA50)";
  const e20 = ema(closes, 20);
  const e50 = ema(closes, 50);
  const i = closes.length - 1;
  const back = i - 10;
  const c = closes[i];
  if (!Number.isFinite(e50[i]) || back < 0 || !Number.isFinite(e50[back])) {
    return { id: "ema", name, vote: 0, weight: 1, detail: "کندل کافی برای EMA50 نیست." };
  }
  const rising = e50[i] > e50[back];
  const falling = e50[i] < e50[back];
  if (c > e20[i] && e20[i] > e50[i] && rising) {
    return { id: "ema", name, vote: 1, weight: 1, detail: "قیمت بالای EMA20، EMA20 بالای EMA50 و EMA50 رو به بالا." };
  }
  if (c < e20[i] && e20[i] < e50[i] && falling) {
    return { id: "ema", name, vote: -1, weight: 1, detail: "قیمت زیر EMA20، EMA20 زیر EMA50 و EMA50 رو به پایین." };
  }
  const where = c > e50[i] ? "بالای" : "زیر";
  return { id: "ema", name, vote: 0, weight: 1, detail: `میانگین‌ها هم‌جهت نیستند (قیمت ${where} EMA50).` };
}

/** Signal 3: ADX / DMI — is there a real trend (ADX ≥ 20) and which side is stronger (+DI vs −DI). */
function adxSignal(candles: Candle[]): TrendSignal {
  const name = "قدرت روند (ADX)";
  const series = adx(candles, 14);
  const last = series[series.length - 1];
  if (!last || !Number.isFinite(last.adx)) {
    return { id: "adx", name, vote: 0, weight: 1, detail: "کندل کافی برای ADX نیست." };
  }
  const nums = `ADX ${fmt(last.adx)} · ‎+DI ${fmt(last.plusDi)} / ‎−DI ${fmt(last.minusDi)}`;
  if (last.adx < ADX_TRENDING) {
    return { id: "adx", name, vote: 0, weight: 1, detail: `زیر ${fmt(ADX_TRENDING)}: بازار رنج است و روند قوی ندارد (${nums}).` };
  }
  const vote = last.plusDi > last.minusDi ? 1 : last.plusDi < last.minusDi ? -1 : 0;
  const side = vote > 0 ? "خریداران" : vote < 0 ? "فروشندگان" : "هیچ طرف";
  return { id: "adx", name, vote, weight: 1, detail: `روند واقعی وجود دارد و دست ${side} بالاست (${nums}).` };
}

/** Signal 4: slope of a straight line fitted through all closes of the window, kept only if the move is clean. */
function regressionSignal(closes: number[], atr: number): TrendSignal {
  const name = "شیب کلی قیمت (رگرسیون خطی)";
  const reg = linearRegression(closes);
  if (!reg) return { id: "regression", name, vote: 0, weight: 1, detail: "کندل کافی نیست." };
  const lastClose = closes[closes.length - 1];
  const move = (Math.abs(reg.movePercent) / 100) * lastClose;
  const nums = `تغییر ${fmt(reg.movePercent, 1)}٪ · نظم حرکت R² ${fmt(reg.r2, 2)}`;
  const bigEnough = Number.isFinite(atr) && atr > 0 ? move >= 2 * atr : true;
  if (reg.r2 < REGRESSION_MIN_R2 || !bigEnough) {
    return { id: "regression", name, vote: 0, weight: 1, detail: `حرکت کلی نامنظم یا کوچک است (${nums}).` };
  }
  const vote = reg.movePercent > 0 ? 1 : -1;
  return { id: "regression", name, vote, weight: 1, detail: `${vote > 0 ? "رو به بالا" : "رو به پایین"} با حرکت منظم (${nums}).` };
}

/** ADX at or above this means a real trend (Wilder's usual threshold). */
export const ADX_TRENDING = 20;
/** Regression line must explain at least this share of the moves to count. */
export const REGRESSION_MIN_R2 = 0.3;
/** Weighted score needed (out of 5) to call a trend. */
export const TREND_MIN_SCORE = 3;

/**
 * Decides the trend from the latest `windowSize` closed candles by combining
 * four independent, widely used methods. Each one votes up (+1), down (−1)
 * or no opinion (0):
 *
 *   1. Market structure (Dow theory): HH + HL = up, LH + LL = down,
 *      cancelled by a close through the last swing (break of structure). Weight 2.
 *   2. EMA alignment: close > EMA20 > EMA50 and EMA50 rising (mirror for down).
 *   3. ADX / DMI: ADX ≥ 20 means a real trend; +DI vs −DI gives its side.
 *   4. Linear regression of the closes: the fitted slope counts only when the
 *      move is orderly (R² ≥ 0.3) and larger than two average candle ranges.
 *
 * Total score −5…+5. Up at +3 or more, down at −3 or less, otherwise neutral,
 * so one method alone can never decide, and the structure (weight 2) plus at
 * least one indicator — or all three indicators — must agree.
 *
 * Indicators use all the history that was loaded so EMA50/ADX are warmed up
 * properly, but only the last `windowSize` candles decide the structure and
 * the regression slope.
 */
export function detectTrend(
  candles: Candle[],
  pivots: SwingPoint[],
  tolerance: number,
  stepMs: number,
  windowSize = 100,
): TrendResult {
  const n = candles.length;
  const start = Math.max(0, n - windowSize);
  const windowPivots = pivots.filter((p) => p.index >= start);
  const swings = labelSwings(windowPivots, tolerance);
  const highs = swings.filter((s) => s.type === "high");
  const lows = swings.filter((s) => s.type === "low");
  const lastSwingHigh = highs[highs.length - 1] ?? null;
  const lastSwingLow = lows[lows.length - 1] ?? null;
  const lastClose = candles[n - 1]?.close ?? Number.NaN;
  const extendTo = (candles[n - 1]?.time ?? 0) + stepMs;

  const closes = candles.map((c) => c.close);
  const atrSeries = adx(candles, 14);
  const atr = atrSeries[n - 1]?.atr ?? Number.NaN;

  const structure = structureSignal(swings, lastClose);
  const signals: TrendSignal[] = [
    structure.signal,
    emaSignal(closes),
    adxSignal(candles),
    regressionSignal(closes.slice(start), atr),
  ];
  const maxScore = signals.reduce((a, s) => a + s.weight, 0);
  const score = signals.reduce((a, s) => a + s.vote * s.weight, 0);

  const direction: TrendDirection = score >= TREND_MIN_SCORE ? "up" : score <= -TREND_MIN_SCORE ? "down" : "neutral";
  const strength = direction === "neutral" ? 0 : Math.abs(score) / maxScore;

  const agreeing = signals.filter((s) => (direction === "up" ? s.vote > 0 : direction === "down" ? s.vote < 0 : false)).length;
  const reason =
    direction === "neutral"
      ? `خنثی: امتیاز ${fmt(score)} از ±${fmt(maxScore)} (برای روند حداقل ${fmt(TREND_MIN_SCORE)} لازم است). ${structure.signal.detail}`
      : `${direction === "up" ? "صعودی" : "نزولی"}: ${fmt(agreeing)} از ${fmt(signals.length)} روش موافق‌اند، امتیاز ${fmt(Math.abs(score))} از ${fmt(maxScore)}. ${structure.signal.detail}`;

  const trendLine =
    direction === "neutral" ? null : findTrendLine(candles, windowPivots, direction, tolerance, extendTo);

  return {
    swings,
    lastSwingHigh,
    lastSwingLow,
    direction,
    strength: Number(strength.toFixed(2)),
    score,
    maxScore,
    signals,
    windowCandles: n - start,
    reason,
    trendLine,
  };
}
