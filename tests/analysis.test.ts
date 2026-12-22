/**
 * Algorithm tests. The candles here are deterministic test fixtures used only
 * to verify the algorithms — the app itself only ever analyses live Toobit data.
 */
import { describe, expect, it } from "vitest";
import { analyzeCandles, InsufficientDataError } from "@/lib/analysis";
import { adx, ema, linearRegression } from "@/lib/analysis/indicators";
import { zigzagPivots } from "@/lib/analysis/swings";
import { splitCandles } from "@/lib/candles";
import type { Candle } from "@/lib/types";

const H = 3_600_000;

/** Builds candles that follow a piecewise-linear path through `points` (price waypoints). */
function pathCandles(points: number[], barsPerLeg = 8, start = 0): Candle[] {
  const out: Candle[] = [];
  let t = start;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    for (let k = 0; k < barsPerLeg; k++) {
      const o = a + ((b - a) * k) / barsPerLeg;
      const c = a + ((b - a) * (k + 1)) / barsPerLeg;
      out.push({ time: t, open: o, close: c, high: Math.max(o, c) + 0.2, low: Math.min(o, c) - 0.2, volume: 1 });
      t += H;
    }
  }
  return out;
}

describe("zigzag", () => {
  it("confirms alternating pivots only after a real reversal", () => {
    const candles = pathCandles([100, 110, 104, 115, 108, 120, 112]);
    const piv = zigzagPivots(candles, 3);
    for (let i = 1; i < piv.length; i++) expect(piv[i].type).not.toBe(piv[i - 1].type);
    expect(piv.map((p) => p.type)).toEqual(["low", "high", "low", "high", "low", "high"]);
  });
});

describe("trend detection", () => {
  it("detects an uptrend from higher highs and higher lows and draws a rising line", () => {
    const candles = pathCandles([100, 110, 104, 115, 108, 120, 112, 126, 118, 124]);
    const r = analyzeCandles(candles, "1h");
    expect(r.trend.direction).toBe("up");
    expect(r.trend.trendLine?.direction).toBe("up");
    expect(r.trend.trendLine!.to.price).toBeGreaterThan(r.trend.trendLine!.from.price);
  });

  it("detects a downtrend from lower highs and lower lows", () => {
    const candles = pathCandles([130, 120, 126, 115, 122, 110, 117, 104, 111, 106]);
    const r = analyzeCandles(candles, "1h");
    expect(r.trend.direction).toBe("down");
    expect(r.trend.trendLine?.direction).toBe("down");
  });

  it("reports neutral for a sideways range", () => {
    const candles = pathCandles([100, 110, 100, 110, 100, 110, 100, 110, 100, 105]);
    const r = analyzeCandles(candles, "1h");
    expect(r.trend.direction).toBe("neutral");
    expect(r.trend.trendLine).toBeNull();
  });

  it("does not flip on one or two candles against the trend", () => {
    const candles = pathCandles([100, 110, 104, 115, 108, 120, 112, 126, 118, 124]);
    const last = candles[candles.length - 1];
    // one sharp red candle that stays above the last higher low
    candles.push({ time: last.time + H, open: 124, close: 121, high: 124.2, low: 120.8, volume: 1 });
    expect(analyzeCandles(candles, "1h").trend.direction).toBe("up");
  });

  it("explains the decision with four votes and a score out of 5", () => {
    const candles = pathCandles([100, 110, 104, 115, 108, 120, 112, 126, 118, 124]);
    const t = analyzeCandles(candles, "1h").trend;
    expect(t.signals.map((s) => s.id)).toEqual(["structure", "ema", "adx", "regression"]);
    expect(t.maxScore).toBe(5);
    expect(t.score).toBeGreaterThanOrEqual(3);
    expect(t.score).toBe(t.signals.reduce((a, s) => a + s.vote * s.weight, 0));
  });

  it("only looks at the last 100 candles", () => {
    // A long old downtrend followed by a clean uptrend of more than 100 candles.
    const old = pathCandles([300, 260, 280, 230, 250, 200, 215, 170], 10);
    const recent = pathCandles([170, 180, 175, 188, 182, 196, 189, 204, 197, 212, 205, 220, 214], 10, old[old.length - 1].time + H);
    const candles = [...old, ...recent];
    const t = analyzeCandles(candles, "1h").trend;
    expect(t.windowCandles).toBe(100);
    expect(t.direction).toBe("up");
    expect(t.swings.every((s) => s.index >= candles.length - 100)).toBe(true);
  });

  it("refuses to analyse too few candles", () => {
    expect(() => analyzeCandles(pathCandles([100, 101], 5), "1h")).toThrow(InsufficientDataError);
  });
});

describe("support and resistance", () => {
  it("finds a resistance above and a support below a repeatedly tested range", () => {
    const candles = pathCandles([100, 110, 100, 110, 100, 110, 100, 110, 100, 105]);
    const r = analyzeCandles(candles, "1h");
    const res = r.levels.resistances[0];
    const sup = r.levels.supports[0];
    expect(res).toBeDefined();
    expect(sup).toBeDefined();
    expect(res.low).toBeLessThanOrEqual(110.3);
    expect(res.high).toBeGreaterThanOrEqual(109.8);
    expect(sup.low).toBeLessThanOrEqual(100.2);
    expect(sup.high).toBeGreaterThanOrEqual(99.7);
    expect(res.swingCount).toBeGreaterThanOrEqual(3);
  });
});

describe("candle split", () => {
  it("separates the forming candle from closed ones", () => {
    const now = 10 * H + 1000;
    const candles: Candle[] = [8, 9, 10].map((i) => ({ time: i * H, open: 1, high: 1, low: 1, close: 1, volume: 1 }));
    const { closed, forming } = splitCandles(candles, "1h", now);
    expect(closed).toHaveLength(2);
    expect(forming?.time).toBe(10 * H);
  });
});

describe("indicators", () => {
  it("EMA of a flat series is the series itself", () => {
    const e = ema(Array(60).fill(5), 20);
    expect(Number.isNaN(e[18])).toBe(true);
    expect(e[59]).toBeCloseTo(5);
  });

  it("ADX is high with +DI on top in a steady rise, and low in a flat market", () => {
    const rising = pathCandles([100, 160], 80);
    const r = adx(rising)[rising.length - 1];
    expect(r.adx).toBeGreaterThan(25);
    expect(r.plusDi).toBeGreaterThan(r.minusDi);
    const flat = pathCandles([100, 102, 100, 102, 100, 102, 100, 102, 100, 102, 100], 8);
    expect(adx(flat)[flat.length - 1].adx).toBeLessThan(20);
  });

  it("regression gives the side and how clean the move is", () => {
    const up = Array.from({ length: 100 }, (_, i) => 100 * 1.01 ** i);
    const reg = linearRegression(up)!;
    expect(reg.movePercent).toBeGreaterThan(150);
    expect(reg.r2).toBeCloseTo(1, 5);
    const zigzag = Array.from({ length: 100 }, (_, i) => (i % 2 ? 101 : 99));
    expect(linearRegression(zigzag)!.r2).toBeLessThan(0.05);
  });
});
