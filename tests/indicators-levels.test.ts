/** RSI / EMA 200 / support-resistance / RSI sorting. Fixtures only — the app itself uses live Toobit data. */
import { describe, expect, it } from "vitest";
import { analyzeCandles, type AnalysisOptions, type PriceZone } from "@/lib/analysis";
import { ema, emaNext, rsi, rsiNext } from "@/lib/analysis/indicators";
import { WEIGHTS } from "@/lib/analysis/levels";
import { buildHigher, classicPivots, weeklyFromDaily } from "@/lib/analysis/pivots";
import { isValidCandle, rsiDataProblem, splitCandles } from "@/lib/candles";
import { nextRsiSort, readRsi, sortByRsi, type RsiReading } from "@/lib/rsi";
import type { ScanItem } from "@/lib/scan-types";
import type { Candle, Timeframe } from "@/lib/types";

const H = 3_600_000;
const DAY = 24 * H;

/** Candles along straight legs between price waypoints. `volumeAt` sets the volume at waypoint i. */
function path(points: number[], bars = 10, volumeAt: (i: number) => number = () => 100, step = H, start = 0): Candle[] {
  const out: Candle[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    for (let k = 0; k < bars; k++) {
      const open = points[i] + ((points[i + 1] - points[i]) * k) / bars;
      const close = points[i] + ((points[i + 1] - points[i]) * (k + 1)) / bars;
      const volume = k === 0 ? volumeAt(i) : k === bars - 1 ? volumeAt(i + 1) : 100;
      out.push({ time: start + out.length * step, open, close, high: Math.max(open, close) + 0.2, low: Math.min(open, close) - 0.2, volume });
    }
  }
  return out;
}

const levels = (c: Candle[], o: Partial<AnalysisOptions> = {}, tf: Timeframe = "1h") => {
  const l = analyzeCandles(c, tf, o).levels;
  return [...l.supports, ...l.resistances];
};
const at = (zones: PriceZone[], price: number) => zones.find((z) => z.low <= price + 0.4 && z.high >= price - 0.4);

describe("RSI", () => {
  // The worked example published with Wilder's method (first value 70.5, then 66.2, 66.5, 69.3, 66.4, 57.9).
  const closes = [
    44.3389, 44.0902, 44.1497, 43.6124, 44.3278, 44.8264, 45.0955, 45.4245, 45.8433, 46.0826, 45.8931, 46.0328, 45.614, 46.282, 46.282,
    46.0028, 46.0328, 46.4116, 46.2222, 45.6439,
  ];

  it("matches the published Wilder example", () => {
    const { values } = rsi(closes, 14);
    expect(values.slice(0, 14).every(Number.isNaN)).toBe(true);
    [70.53, 66.32, 66.55, 69.41, 66.36, 57.97].forEach((v, i) => expect(values[14 + i]).toBeCloseTo(v, 1));
  });

  it("a live step equals a full recalculation, for any period", () => {
    for (const p of [2, 7, 14]) {
      const { state } = rsi(closes.slice(0, -1), p);
      expect(rsiNext(state!, closes[closes.length - 1])).toBeCloseTo(rsi(closes, p).values.at(-1)!, 10);
    }
  });

  it("gives 100 / 0 at the extremes and no value for a frozen price or short history", () => {
    const up = Array.from({ length: 30 }, (_, i) => 100 + i);
    expect(rsi(up).values.at(-1)).toBe(100);
    expect(rsi([...up].reverse()).values.at(-1)).toBe(0);
    expect(rsi(Array(30).fill(5)).values.at(-1)).toBeNaN();
    expect(rsi(up.slice(0, 14)).state).toBeNull();
  });
});

describe("EMA 200", () => {
  it("starts from the simple average of 200 closes and follows the textbook recursion", () => {
    const closes = Array.from({ length: 260 }, (_, i) => 100 + Math.sin(i / 9) * 10 + i * 0.1);
    const e = ema(closes, 200);
    expect(e[198]).toBeNaN();
    expect(e[199]).toBeCloseTo(closes.slice(0, 200).reduce((a, b) => a + b, 0) / 200, 10);
    expect(e[200]).toBeCloseTo(e[199] + (2 / 201) * (closes[200] - e[199]), 10);
    expect(emaNext(e[258], closes[259], 200)).toBeCloseTo(e[259], 10);
  });
});

describe("bad data", () => {
  const good = path([100, 110, 100, 110, 100, 110]);
  const now = good.at(-1)!.time + H;

  it("rejects impossible candles and duplicate times", () => {
    expect(isValidCandle({ ...good[0], high: 1, low: 2 })).toBe(false);
    expect(isValidCandle({ ...good[0], close: Number.NaN })).toBe(false);
    expect(splitCandles([good[0], good[0], good[1]], "1h", now).closed).toHaveLength(2);
  });

  it("refuses an RSI on short, holed or outdated data", () => {
    expect(rsiDataProblem(good, "1h", 14, now)).toBeNull();
    expect(rsiDataProblem(good.slice(-20), "1h", 14, now)).not.toBeNull();
    expect(rsiDataProblem([...good.slice(0, 20), ...good.slice(30)], "1h", 14, now)).not.toBeNull();
    expect(rsiDataProblem(good, "1h", 14, now + 10 * H)).not.toBeNull();
  });
});

describe("support and resistance", () => {
  const range = [105, 110, 100, 110, 100, 110, 100, 110, 100, 105];

  it("scores 0–100 and the parts add up to the score", () => {
    const zones = levels(path(range));
    expect(zones.length).toBeGreaterThanOrEqual(2);
    for (const z of zones) {
      expect(z.strength).toBeGreaterThanOrEqual(0);
      expect(z.strength).toBeLessThanOrEqual(100);
      expect(Math.abs(z.scoreParts.reduce((a, p) => a + p.points, 0) - z.strength)).toBeLessThan(1);
      expect(z.scoreParts.reduce((a, p) => a + p.max, 0)).toBeCloseTo(100, 0);
    }
  });

  it("does not show a broken support as active", () => {
    const zones = levels(path([105, 110, 100, 110, 100, 110, 100, 110, 85]));
    expect(at(zones, 100)).toBeUndefined();
  });

  it("detects the role change once the broken support is retested from below", () => {
    const z = at(levels(path([105, 110, 100, 110, 100, 110, 100, 110, 88, 100, 88, 92])), 100);
    expect(z).toMatchObject({ kind: "resistance", flipped: true });
  });

  it("cannot be validated by the number of touches alone", () => {
    expect(WEIGHTS.touches).toBeLessThanOrEqual(20);
    // 20 tiny taps on 100 inside a wide-ranging market: never a real reaction.
    const big = path([130, 101, 130, 101, 130, 101.5]);
    const taps = path(Array.from({ length: 41 }, (_, i) => (i % 2 ? 100 : 101.5)), 2, () => 100, H, big.at(-1)!.time + H);
    const z = at(levels([...big, ...taps], { srSensitivity: "low" }), 100);
    expect(z).toBeUndefined();
  });

  it("ignores an area that price keeps running straight through", () => {
    // 100 lies in the middle of the range: crossed on every leg, never respected.
    expect(at(levels(path([90, 110, 90, 110, 90, 110, 90, 110, 90, 104]), { srSensitivity: "high" }), 100)).toBeUndefined();
  });

  it("rewards volume and stronger reactions", () => {
    const quiet = at(levels(path(range)), 100)!;
    const loud = at(levels(path(range, 10, (i) => (range[i] === 100 ? 400 : 100))), 100)!;
    expect(loud.strength).toBeGreaterThan(quiet.strength);
  });

  it("never returns overlapping zones and respects count and sensitivity", () => {
    const c = path([100, 110, 101, 109, 99.5, 111, 104, 110.5, 100.5, 115, 109.8, 116, 105, 115.5, 104.4, 112, 108]);
    for (const srSensitivity of ["low", "medium", "high"] as const) {
      const zones = levels(c, { srSensitivity }).sort((a, b) => a.low - b.low);
      for (let i = 1; i < zones.length; i++) expect(zones[i].low).toBeGreaterThan(zones[i - 1].high);
    }
    expect(levels(c, { srSensitivity: "low" }).length).toBeLessThanOrEqual(levels(c, { srSensitivity: "high" }).length);
    const one = analyzeCandles(c, "1h", { maxZonesPerSide: 1 }).levels;
    expect(one.supports.length).toBeLessThanOrEqual(1);
    expect(one.resistances.length).toBeLessThanOrEqual(1);
  });

  it("is confirmed by a higher timeframe that has the same zone", () => {
    const higher = [{ label: "4h", candles: path([...range, ...range.slice(1)], 6, () => 100, 4 * H) }];
    const z = at(levels(path(range), { higher }), 100)!;
    expect(z.timeframes).toEqual(["1h", "4h"]);
    expect(z.scoreParts.find((p) => p.id === "mtf")!.points).toBeGreaterThan(5);
  });
});

describe("pivots and weekly candles", () => {
  const monday = Date.UTC(2026, 0, 5);
  const daily = path([100, 121], 21, () => 1, DAY, monday);

  it("uses the last completed period only", () => {
    const hours = path([100, 124, 100, 110], 24, () => 1, H, monday); // three full days
    const p = classicPivots(hours, "15m").find((x) => x.label === "P")!;
    const day2 = hours.slice(24, 48);
    const hi = Math.max(...day2.map((c) => c.high));
    const lo = Math.min(...day2.map((c) => c.low));
    expect(p.price).toBeCloseTo((hi + lo + day2[23].close) / 3, 10);
  });

  it("builds only complete Monday-to-Sunday weeks", () => {
    expect(weeklyFromDaily(daily)).toHaveLength(3);
    expect(weeklyFromDaily(daily.slice(2, 20))).toHaveLength(1);
    expect(buildHigher("4h", [], { "1d": daily }).map((h) => h.label)).toEqual(["1d", "1w"]);
  });
});

describe("RSI column", () => {
  const candles = path([100, 110, 100, 110, 100, 107]);
  const last = candles.at(-1)!;
  const { state } = rsi(candles.map((c) => c.close));
  const item = { symbol: "A", ok: false, error: "", retryable: false, rsi: { ok: true, time: last.time, ...state! } } as ScanItem;

  it("adds the live price as the forming candle", () => {
    const r = readRsi(item, 108, "1h", last.time + 1.5 * H)!;
    expect(r.value).toBeCloseTo(rsi([...candles.map((c) => c.close), 108]).values.at(-1)!, 10);
    expect(r.updating).toBe(false);
  });

  it("marks late values and drops outdated or invalid ones", () => {
    expect(readRsi(item, 108, "1h", last.time + 2.1 * H)!.updating).toBe(true);
    expect(readRsi(item, 108, "1h", last.time + 9 * H)!.value).toBeNull();
    expect(readRsi(item, Number.NaN, "1h", last.time + 1.5 * H)!.value).toBeNull();
    expect(readRsi(undefined, 1, "1h", 0)).toBeUndefined();
  });

  it("cycles low→high, high→low, off, with unknown values always last", () => {
    expect(nextRsiSort(null)).toBe("asc");
    expect(nextRsiSort("asc")).toBe("desc");
    expect(nextRsiSort("desc")).toBeNull();
    const rows = ["A", "B", "C", "D"].map((symbol) => ({ symbol }));
    const v = (value: number | null): RsiReading => ({ value, updating: false, note: null });
    const readings = { A: v(55), B: v(null), C: v(20), D: v(80) };
    const order = (s: "asc" | "desc" | null) => sortByRsi(rows, readings, s).map((r) => r.symbol).join("");
    expect(order("asc")).toBe("CADB");
    expect(order("desc")).toBe("DACB");
    expect(order(null)).toBe("ABCD");
  });
});
