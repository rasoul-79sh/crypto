import { describe, expect, it } from "vitest";
import { bigTrends, runMtf } from "@/lib/futures/mtf";
import { choosePattern, runPatterns } from "@/lib/futures/patterns";
import { readStructure, trendAt } from "@/lib/futures/structure";
import { FRESH, liveState, replay } from "@/lib/futures/trade";
import { NO_RECORD, PATTERN_IDS, type FuturesSignal, type PatternId, type RuleResult, type TradeRecord } from "@/lib/futures/types";
import { TIMEFRAME_MS, type Candle, type Timeframe } from "@/lib/types";

const M15 = TIMEFRAME_MS["15m"];
const START = Date.UTC(2024, 0, 1);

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
const mirror = (c: Candle[], about = 200): Candle[] => c.map((x) => ({ ...x, open: about - x.open, close: about - x.close, high: about - x.low, low: about - x.high }));
const signal = (o: Partial<FuturesSignal> = {}): FuturesSignal => ({
  side: "long", timeframe: "1h", time: 0, entry: 100, stop: 95, target: 110, rr: 2, limit: 101, strength: 50, parts: [], title: "x", reasons: [], level: { low: 1, high: 1, name: "" }, ...o,
});
const rule = (s: FuturesSignal | null): RuleResult => ({ signal: s, note: "", record: NO_RECORD });

describe("market structure", () => {
  it("reads HH+HL as up, LH+LL as down, and a broken structure as sideways", () => {
    const up = legs([100, 110, 105, 116, 111, 122, 117, 126]);
    expect(trendAt(readStructure(up, 2), up.length - 1)?.direction).toBe("up");
    const down = mirror(up);
    expect(trendAt(readStructure(down, 2), down.length - 1)?.direction).toBe("down");
    const broken = legs([100, 110, 105, 116, 111, 122, 117, 126, 108]);
    expect(trendAt(readStructure(broken, 2), broken.length - 1)?.direction).toBe("neutral");
  });
  it("calls the first break against the structure CHoCH and the next one BOS", () => {
    const c = legs([100, 110, 105, 116, 111, 122, 105, 112, 98]);
    const b = readStructure(c, 2).breaks.map((x) => `${x.kind}${x.dir}`);
    expect(b.slice(-2)).toEqual(["CHoCH-1", "BOS-1"]);
  });
  it("never changes what it said earlier when candles are added", () => {
    const c = walk(4242, 800);
    const all = readStructure(c, 2);
    for (const n of [200, 333, 512, 700]) {
      const part = readStructure(c.slice(0, n), 2);
      expect(all.known.slice(0, n)).toEqual(part.known);
      expect(all.breaks.filter((b) => b.index < n).map((b) => [b.index, b.kind, b.dir])).toEqual(part.breaks.map((b) => [b.index, b.kind, b.dir]));
      expect(trendAt(all, n - 1)).toEqual(trendAt(part, n - 1));
    }
  });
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
  it("does not repeat a signal while its position is open, but turns around on an opposite one", async () => {
    const r = await replay(flat(8), 0, (i) => (i === 1 || i === 3 ? signal() : i === 5 ? signal({ side: "short", stop: 105, target: 90 }) : null));
    expect(r.trades).toHaveLength(1);
    expect(r.trades[0].exit).toBe("flip");
    expect(r.open).toMatchObject({ index: 5, signal: { side: "short" } });
  });
});

describe("strategy 1", () => {
  const seeds = Array.from({ length: 12 }, (_, k) => k * 7717 + 13);
  it("gives valid plans in both directions for every pattern, and no edge on pure chance", async () => {
    const total: Record<string, TradeRecord> = {};
    const sides: Record<string, Set<string>> = {};
    for (const seed of seeds) {
      const c = walk(seed, 1000);
      for (const [id, r] of Object.entries(await runPatterns(c, "15m"))) {
        const t = (total[id] ??= { trades: 0, wins: 0, sumR: 0 });
        t.trades += r.record.trades;
        t.wins += r.record.wins;
        t.sumR += r.record.sumR;
      }
      for (let n = 200; n < 1000; n += 40) {
        const rules = await runPatterns(c.slice(0, n), "15m");
        for (const id of PATTERN_IDS) {
          const s = rules[id].signal;
          if (!s) continue;
          (sides[id] ??= new Set()).add(s.side);
          const d = s.side === "long" ? 1 : -1;
          expect(d * (s.entry - s.stop)).toBeGreaterThan(0);
          expect(d * (s.target - s.entry)).toBeGreaterThan(0);
          expect(s.rr).toBeGreaterThanOrEqual(1.5 - 1e-9);
          expect(s.rr).toBeLessThanOrEqual(2 + 1e-9);
          expect(s.strength).toBeGreaterThanOrEqual(0);
          expect(s.strength).toBeLessThanOrEqual(100);
          expect(s.time).toBeGreaterThan(c[n - 1].time - FRESH * M15);
        }
      }
    }
    for (const id of PATTERN_IDS) {
      expect(total[id].trades).toBeGreaterThan(20);
      if (id !== "quasimodo") expect([...(sides[id] ?? [])].sort()).toEqual(["long", "short"]);
      expect(total[id].sumR / total[id].trades).toBeLessThan(0.15); // costs only, no hidden look-ahead
    }
  });
  it("finds a textbook Quasimodo on a level, in both directions", async () => {
    const swings = Array.from({ length: 30 }, (_, k) => (k % 2 ? 110 : 125));
    // …level at 110, fall to 80, shoulder 110, low 99, head 117, break to 92, back to 110, refused
    const sell = legs([...swings, 125, 80, 110, 99, 117, 92, 110, 100]).slice(0, -4);
    for (const [c, side] of [[sell, "short"], [mirror(sell, 250), "long"]] as const) {
      const s = (await runPatterns(c, "15m")).quasimodo.signal;
      expect(s?.side).toBe(side);
      expect(s!.time).toBe(c[c.length - 1].time);
      const head = side === "short" ? 117 : 133;
      expect((side === "short" ? 1 : -1) * (s!.stop - head)).toBeGreaterThan(0); // stop behind the head
      // One candle earlier price had only arrived at the level: no signal yet.
      expect((await runPatterns(c.slice(0, -1), "15m")).quasimodo.signal).toBeNull();
    }
  });
  it("finds a liquidity sweep only when the candle closes back inside", async () => {
    const swings = Array.from({ length: 30 }, (_, k) => (k % 2 ? 112 : 100));
    const base = legs([...swings, 100, 118, 106, 117]);
    const last = (close: number): Candle => ({ time: START + base.length * M15, open: 116.5, high: 120, low: Math.min(114, close), close, volume: 20 });
    for (const flip of [false, true]) {
      const run = async (close: number) => (await runPatterns(flip ? mirror([...base, last(close)], 220) : [...base, last(close)], "15m")).sweep.signal;
      expect((await run(114.5))?.side).toBe(flip ? "long" : "short");
      expect(await run(119.5)).toBeNull();
    }
  });
  it("shows the same signal later as it did live (no repainting)", async () => {
    const c = walk(991, 700);
    for (let n = 300; n < 690; n += 13) {
      const now = await runPatterns(c.slice(0, n), "15m");
      const next = await runPatterns(c.slice(0, n + 1), "15m");
      for (const id of PATTERN_IDS) {
        const a = now[id].signal;
        const b = next[id].signal;
        if (a && b && a.time === b.time) expect(b).toEqual(a);
      }
    }
  });
  it("mixes the enabled patterns without contradiction", () => {
    const base = { quasimodo: rule(null), structure: rule(null), sweep: rule(null) } as Record<PatternId, RuleResult>;
    const long = signal({ time: 5 });
    const short = signal({ time: 5, side: "short" });
    expect(choosePattern({ ...base, sweep: rule(long), structure: rule(short) }, PATTERN_IDS).signal).toBeNull();
    expect(choosePattern({ ...base, sweep: rule(long), structure: rule(short) }, ["sweep"]).signal?.side).toBe("long");
    expect(choosePattern({ ...base, sweep: rule({ ...long, time: 4 }), structure: rule(short) }, PATTERN_IDS).signal?.side).toBe("short");
    expect(choosePattern({ ...base, sweep: rule(long) }, ["quasimodo"]).signal).toBeNull();
  });
});

describe("strategy 2", () => {
  const market = (seed: number, drift: number) => {
    const all = walk(seed, 96 * 160, drift, 0.006);
    const until = (tf: Timeframe, now: number, limit: number) => group(all, tf).filter((c) => c.time + TIMEFRAME_MS[tf] <= now).slice(-limit);
    return (now: number) => ({ d1: until("1d", now, 400), h4: until("4h", now, 700), h1: until("1h", now, 1000), m15: all.filter((c) => c.time + M15 <= now).slice(-1000) });
  };
  const END = START + 96 * 160 * M15;

  it("only signals in the direction of both trends, at 1:2 or better", async () => {
    let signals = 0;
    let blocked = 0;
    for (let k = 0; k < 12; k++) {
      const drift = [0, 0.00002, -0.00002][k % 3];
      const data = market(k * 911 + 7, drift)(END);
      const { view, rule: r } = await runMtf(data, END);
      if (!view.aligned) {
        blocked++;
        expect(r.signal).toBeNull();
        expect(r.note).not.toBe("");
      }
      if (!r.signal) expect(r.note).not.toBe("");
    }
    for (let k = 0; k < 30 && signals < 3; k++) {
      const at = market(k * 911 + 7, k % 2 ? 0.00003 : -0.00003);
      for (let back = 0; back < 40; back++) {
        const now = END - back * 12 * M15;
        const data = at(now);
        if (!bigTrends(data).at(now).aligned) continue;
        const { view, rule: r } = await runMtf(data, now);
        if (!r.signal) continue;
        signals++;
        const s = r.signal;
        expect(s.side).toBe(view.aligned);
        expect(s.rr).toBeGreaterThanOrEqual(2);
        const d = s.side === "long" ? 1 : -1;
        expect(d * (s.entry - s.stop)).toBeGreaterThan(0);
        expect(d * (s.stop - (d > 0 ? s.level.low : s.level.high))).toBeLessThan(0); // behind the zone
        expect(view.checks.every((c) => c.ok)).toBe(true);
        break;
      }
    }
    expect(blocked).toBeGreaterThan(0);
    expect(signals).toBeGreaterThan(1);
  });
  it("has no trend without enough daily candles", async () => {
    const data = market(5, 0)(START + 30 * 96 * M15);
    const { view, rule: r } = await runMtf(data, START + 30 * 96 * M15);
    expect(view.daily).toBeNull();
    expect(r.signal).toBeNull();
  });
});

describe("live state", () => {
  it("cancels a signal once price left it", () => {
    expect(liveState(signal(), 100)).toBe("open");
    expect(liveState(signal(), 103)).toBe("far");
    expect(liveState(signal(), 94)).toBe("stopped");
    expect(liveState(signal(), 111)).toBe("done");
    expect(liveState(signal({ side: "short", stop: 105, target: 90, limit: 99 }), 97)).toBe("far");
  });
});
