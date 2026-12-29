import { describe, expect, it } from "vitest";
import { backtest, MIN_RR, pullbackRule, runPullback, trendReader, type FuturesCandles } from "@/lib/futures/pullback";
import { readTrend } from "@/lib/futures/structure";
import { FRESH, liveState, replay } from "@/lib/futures/trade";
import { NO_RECORD, SHORT_WINDOWS, WINDOWS, type FuturesResult, type FuturesSignal, type WaitPlan } from "@/lib/futures/types";
import { findTrendLines, LINE_WINDOW } from "@/lib/futures/trendlines";
import { distanceTo, verdictOf } from "@/lib/futures/view";
import { TIMEFRAME_MS, type Candle, type Timeframe } from "@/lib/types";

const M15 = TIMEFRAME_MS["15m"];
const START = Date.UTC(2024, 0, 1);
const DAYS = 100;

/** Random walk on 15m with a fixed seed. */
function walk(seed: number, n: number, drift = 0, vol = 0.004): Candle[] {
  let s = seed;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  let p = 100;
  return Array.from({ length: n }, (_, i) => {
    const open = p;
    let high = p;
    let low = p;
    for (let k = 0; k < 8; k++) {
      p *= 1 + (rnd() - 0.5) * vol + drift;
      high = Math.max(high, p);
      low = Math.min(low, p);
    }
    return { time: START + i * M15, open, high, low, close: p, volume: 50 + rnd() * 100 };
  });
}
function group(c: Candle[], tf: Timeframe): Candle[] {
  const k = TIMEFRAME_MS[tf] / M15;
  const out: Candle[] = [];
  for (let i = 0; i + k <= c.length; i += k) {
    const g = c.slice(i, i + k);
    out.push({ time: g[0].time, open: g[0].open, close: g[k - 1].close, high: Math.max(...g.map((x) => x.high)), low: Math.min(...g.map((x) => x.low)), volume: g.reduce((a, x) => a + x.volume, 0) });
  }
  return out;
}
const market = (all: Candle[], n = all.length): FuturesCandles => {
  const c = all.slice(0, n);
  return { "1d": group(c, "1d"), "4h": group(c, "4h"), "1h": group(c, "1h"), "15m": c.slice(-1000) };
};
/** Candles whose closes follow straight legs between the given prices, 5 per leg. */
function legs(points: number[], wick = 0.3): Candle[] {
  const out: Candle[] = [];
  for (let p = 1; p < points.length; p++) {
    for (let k = 0; k < 5; k++) {
      const open = points[p - 1] + ((points[p] - points[p - 1]) * k) / 5;
      const close = points[p - 1] + ((points[p] - points[p - 1]) * (k + 1)) / 5;
      out.push({ time: START + out.length * M15, open, close, high: Math.max(open, close) + wick, low: Math.min(open, close) - wick, volume: 10 });
    }
  }
  return out;
}
const mirror = (c: Candle[], about = 250): Candle[] => c.map((x) => ({ ...x, open: about - x.open, close: about - x.close, high: about - x.low, low: about - x.high }));
const zone = { low: 95, high: 96, score: 60, name: "z" };
const signal = (o: Partial<FuturesSignal> = {}): FuturesSignal => ({
  side: "long", time: 0, entry: 100, stop: 95, target: 110, targetName: "", rr: 2, limit: 101, strength: 50, parts: [], title: "x", reasons: [], zone, ...o,
});

describe("trend of the last candles", () => {
  const up = legs([100, 110, 105, 116, 111, 122, 117, 126]);
  it("reads rising and falling structure, and is neutral in a range", () => {
    expect(readTrend(up)?.direction).toBe("up");
    expect(readTrend(mirror(up))?.direction).toBe("down");
    expect(readTrend(legs([100, 110, 100, 110, 100, 110, 100, 105]))?.direction).toBe("neutral");
  });
  it("says nothing about too few candles", () => {
    expect(readTrend(up.slice(0, 29))).toBeNull();
  });
  it("looks at exactly the chosen number of closed candles", () => {
    const m = market(walk(77, 96 * DAYS));
    const now = START + 96 * DAYS * M15;
    const cut = { "1d": m["1d"].slice(-WINDOWS["1d"]), "4h": m["4h"].slice(-WINDOWS["4h"]), "1h": m["1h"].slice(-WINDOWS["1h"]) };
    expect(trendReader(cut)(now)).toEqual(trendReader(m)(now));
    // A candle that is still open at `now` is ignored.
    expect(trendReader(m)(now - 1)).toEqual(trendReader({ ...m, "1d": m["1d"].slice(0, -1), "4h": m["4h"].slice(0, -1), "1h": m["1h"].slice(0, -1) })(now));
  });
});

describe("trend lines", () => {
  // Lows on 100, 110, 120: exactly one straight line under them.
  const up = legs([112, 100, 122, 110, 132, 120, 140, 134]);
  it("joins rising lows and falling highs, and counts the touches", () => {
    const line = findTrendLines(up, "15m").find((l) => l.direction === "up");
    expect(line).toMatchObject({ touches: 3, validated: true });
    expect(line!.from.price).toBeCloseTo(99.7, 5);
    const down = findTrendLines(mirror(up), "15m").find((l) => l.direction === "down");
    expect(down).toMatchObject({ touches: 3, validated: true });
  });
  it("drops the line once a candle closed through it", () => {
    const end = up[up.length - 1];
    const crash = { ...end, time: end.time + M15, open: 134, high: 134, low: 104, close: 105 };
    expect(findTrendLines([...up, crash], "15m").some((l) => l.direction === "up")).toBe(false);
  });
  it("finds none in a flat range or in too few candles", () => {
    expect(findTrendLines(legs([100, 110, 100, 110, 100, 110, 100, 105]), "15m")).toEqual([]);
    expect(findTrendLines(up.slice(0, 29), "15m")).toEqual([]);
  });
  it("never has a close beyond it, and does not depend on how much history is loaded", () => {
    let lines = 0;
    for (let k = 0; k < 200; k++) {
      const c = walk(k * 313 + 9, 400);
      const found = findTrendLines(c, "15m");
      expect(findTrendLines(c.slice(-LINE_WINDOW), "15m")).toEqual(found);
      for (const l of found) {
        lines++;
        const d = l.direction === "up" ? 1 : -1;
        const slope = (l.to.price - l.from.price) / (l.to.time - l.from.time);
        expect(d * slope).toBeGreaterThan(0);
        for (const x of c.filter((x) => x.time >= l.from.time)) expect(d * (x.close - (l.from.price + slope * (x.time - l.from.time)))).toBeGreaterThan(-2);
      }
    }
    expect(lines).toBeGreaterThan(50);
  });
});

describe("pullback strategy", () => {
  it("only trades with both big trends, after a turning candle, at 1.5 or better after costs", () => {
    const sides = new Set<string>();
    let signals = 0;
    let blocked = 0;
    for (let k = 0; k < 12; k++) {
      const m = market(walk(k * 911 + 7, 96 * DAYS, [0, 3e-5, -3e-5][k % 3]));
      const { look, trendsAt } = pullbackRule(m);
      const c = m["15m"];
      for (let i = 100; i < c.length; i++) {
        const s = look(i).signal;
        const side = trendsAt(c[i].time + M15).side;
        if (!side) {
          blocked++;
          expect(s).toBeNull();
        }
        if (!s) continue;
        signals++;
        sides.add(s.side);
        const d = s.side === "long" ? 1 : -1;
        expect(s.side).toBe(side);
        expect(s.rr).toBeGreaterThanOrEqual(MIN_RR);
        expect(d * (s.target - s.entry)).toBeGreaterThan(0);
        expect(d * (s.stop - (d > 0 ? s.zone.low : s.zone.high))).toBeLessThan(0); // stop behind the zone
        expect(d * (c[i].close - (c[i].high + c[i].low) / 2)).toBeGreaterThan(0); // the candle turned our way
        expect(s.strength).toBeGreaterThanOrEqual(0);
        expect(s.strength).toBeLessThanOrEqual(100);
      }
    }
    expect(signals).toBeGreaterThan(20);
    expect(blocked).toBeGreaterThan(1000);
    expect([...sides].sort()).toEqual(["long", "short"]);
  }, 60_000);

  it("while waiting, shows a zone on the correct side of the price with room to a target", async () => {
    let waits = 0;
    for (let k = 0; k < 40; k++) {
      const c = walk(k * 577 + 3, 96 * DAYS + k * 5, k % 2 ? 3e-5 : -3e-5);
      const v = await runPullback(market(c));
      if (!v.signal) expect(v.note).not.toBe("");
      if (!v.side) expect(v.wait).toBeNull();
      if (!v.wait) continue;
      waits++;
      const w = v.wait;
      const d = w.side === "long" ? 1 : -1;
      const price = c[c.length - 1].close;
      expect(w.side).toBe(v.side);
      expect(w.rr).toBeGreaterThanOrEqual(MIN_RR);
      expect(d * (price - (d > 0 ? w.zone.low : w.zone.high))).toBeGreaterThan(0);
      expect(d * (w.entry - w.stop)).toBeGreaterThan(0);
      expect(d * (w.target - w.entry)).toBeGreaterThan(0);
    }
    expect(waits).toBeGreaterThan(8);
  }, 60_000);

  it("does not change a signal later (no repainting) and never repeats an open one", async () => {
    let seen = 0;
    for (const seed of [31, 991, 4242, 777, 58]) {
      const c = walk(seed, 96 * DAYS, 3e-5);
      let before: FuturesSignal | null = null;
      for (let n = c.length - 120; n <= c.length; n++) {
        const now = (await runPullback(market(c, n))).signal;
        if (now) {
          seen++;
          expect(now.time).toBeGreaterThan(c[n - 1].time - FRESH * M15);
          // Either the very same signal, or a new one; never the same one with other numbers.
          if (before?.time === now.time) expect([now.entry, now.stop, now.target, now.strength]).toEqual([before.entry, before.stop, before.target, before.strength]);
        }
        before = now;
      }
    }
    expect(seen).toBeGreaterThan(3);
  }, 60_000);

  it("finds no edge in pure chance, with either candle count (no look-ahead)", async () => {
    for (const windows of [WINDOWS, SHORT_WINDOWS]) {
      let trades = 0;
      let sumR = 0;
      for (let k = 0; k < 40; k++) {
        const { record } = await backtest(market(walk(k * 7717 + 13, 96 * DAYS)), windows, 100);
        trades += record.trades;
        sumR += record.sumR;
      }
      expect(trades).toBeGreaterThan(40);
      expect(sumR / trades).toBeLessThan(0.2);
    }
  }, 60_000);

  it("stays out when there is too little history", async () => {
    const v = await runPullback(market(walk(5, 96 * 20)));
    expect(v.side).toBeNull();
    expect(v.signal).toBeNull();
  }, 60_000);
});

describe("replay", () => {
  const flat = (n: number, over: Record<number, Partial<Candle>> = {}): Candle[] =>
    Array.from({ length: n }, (_, i) => ({ time: i, open: 100, high: 101, low: 99, close: 100, volume: 1, ...over[i] }));
  it("assumes the stop when stop and target are in one candle, and charges costs", async () => {
    const r = await replay(flat(5, { 2: { high: 120, low: 90 } }), 0, (i) => (i === 0 ? signal() : null));
    expect(r.trades[0].exit).toBe("stop");
    expect(r.trades[0].r).toBeLessThan(-1);
  });
  it("wins less than the planned ratio because of costs, for both sides", async () => {
    const long = await replay(flat(5, { 2: { high: 111 } }), 0, (i) => (i === 0 ? signal() : null));
    const short = await replay(flat(5, { 2: { low: 89 } }), 0, (i) => (i === 0 ? signal({ side: "short", stop: 105, target: 90 }) : null));
    for (const t of [long.trades[0], short.trades[0]]) {
      expect(t.exit).toBe("target");
      expect(t.r).toBeGreaterThan(1.9);
      expect(t.r).toBeLessThan(2);
    }
  });
  it("does not repeat a signal while its position is open", async () => {
    const r = await replay(flat(8), 0, (i) => (i === 1 || i === 3 ? signal() : null));
    expect(r.trades).toHaveLength(0);
    expect(r.open?.index).toBe(1);
  });
});

describe("what the page says", () => {
  const wait: WaitPlan = { side: "long", entry: 96.2, stop: 94, target: 104, targetName: "", rr: 3, zone, reached: false };
  const result = (o: object): FuturesResult => ({
    symbol: "X", ok: true, lastClose: 100, trends: { "1d": null, "4h": null, "1h": null }, side: "long", signal: null, wait, note: "n", checks: [], record: NO_RECORD, lines: { "15m": [], "1h": [], "4h": [] }, ...o,
  });
  it("buy, wait or stay out", () => {
    expect(verdictOf(result({ signal: signal() }), 100)?.action).toBe("enter");
    expect(verdictOf(result({}), 100)).toMatchObject({ action: "wait", wait });
    expect(verdictOf(result({ side: null, wait: null }), 100)?.action).toBe("no");
    expect(verdictOf(undefined, 100)).toBeNull();
  });
  it("goes back to waiting when price left the signal, and drops a zone price fell through", () => {
    for (const price of [94.5, 103, 111]) expect(verdictOf(result({ signal: signal() }), price)?.action).toBe("wait");
    expect(verdictOf(result({}), 93)?.wait).toBeNull();
    expect(liveState(signal({ side: "short", stop: 105, target: 90, limit: 99 }), 97)).toBe("far");
  });
  it("measures the way to the zone", () => {
    expect(distanceTo(wait, 100)).toBeCloseTo(4, 5);
    expect(distanceTo(wait, 95.5)).toBe(0);
    expect(distanceTo({ side: "short", zone }, 90)).toBeCloseTo(5.56, 1);
  });
});
