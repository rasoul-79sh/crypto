import { describe, expect, it } from "vitest";
import { backtest, estimate, followTrade } from "@/lib/signal/backtest";
import { evaluate, FEE, makePlan, timeMachine, trendAllows, type History } from "@/lib/signal/engine";
import { advise, maxEntry, pnlOf, type Position } from "@/lib/signal/positions";
import type { Candle } from "@/lib/types";

const H4 = 14_400_000;
const D1 = 86_400_000;
const START = Date.UTC(2024, 0, 1);

/** Random walk with a fixed seed; `drift` per tick. */
function walk(seed: number, n: number, drift = 0): Candle[] {
  let s = seed;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  let p = 100;
  return Array.from({ length: n }, (_, i) => {
    const open = p;
    let high = p;
    let low = p;
    for (let k = 0; k < 12; k++) {
      p *= 1 + (rnd() - 0.5) * 0.012 + drift;
      high = Math.max(high, p);
      low = Math.min(low, p);
    }
    return { time: START + i * H4, open, high, low, close: p, volume: 50 + rnd() * 100 };
  });
}
function daily(c: Candle[]): Candle[] {
  const out: Candle[] = [];
  for (let i = 0; i + 6 <= c.length; i += 6) {
    const g = c.slice(i, i + 6);
    out.push({ time: g[0].time, open: g[0].open, close: g[5].close, high: Math.max(...g.map((x) => x.high)), low: Math.min(...g.map((x) => x.low)), volume: 1 });
  }
  return out;
}
const history = (all: Candle[], n = 1000): History => ({ timeframe: "4h", closed: all.slice(-n), downloaded: { "1d": daily(all) }, btc: null });

const candle = (i: number, open: number, high: number, low: number, close: number): Candle => ({ time: i * H4, open, high, low, close, volume: 1 });
const plan = { entry: 100, stop: 90, target: 120, rr: 2, atResistance: false, underSupport: true };

/** The rule on 30 coins that move by pure chance. */
const noise = { trades: 0, wins: 0, sumR: 0, medianHold: null as number | null };
for (let k = 1; k <= 30; k++) {
  const s = await backtest(history(walk(k * 7717 + 13, 3000)));
  noise.trades += s.trades;
  noise.wins += s.wins;
  noise.sumR += s.sumR;
}

describe("trade plan", () => {
  it("puts the stop below support and the target at twice the risk", () => {
    const p = makePlan(100, [{ low: 97, high: 98, strength: 70 }], [], 2, 98);
    expect(p.stop).toBeCloseTo(96.5);
    expect(p.target).toBeCloseTo(107);
    expect(p.rr).toBeCloseTo(2);
  });
  it("ends the target below a resistance that is in the way", () => {
    const p = makePlan(100, [{ low: 97, high: 98, strength: 70 }], [{ low: 103, high: 104, strength: 70 }], 2, 98);
    expect(p.target).toBe(103);
    expect(p.rr).toBeLessThan(1);
  });
  it("knows the highest price still worth paying", () => {
    const m = maxEntry(plan);
    expect((plan.target - m) / (m - plan.stop)).toBeCloseTo(1.5);
  });
});

describe("trend filter", () => {
  it("never allows a buy against any falling trend", () => {
    expect(trendAllows("up", "down", null)).toBe(false);
    expect(trendAllows("up", "up", "down")).toBe(false);
    expect(trendAllows("down", "up", "up")).toBe(false);
    expect(trendAllows("neutral", "neutral", null)).toBe(false);
    expect(trendAllows("neutral", "up", "up")).toBe(true);
    expect(trendAllows("up", null, null)).toBe(true);
  });
});

describe("backtest", () => {
  it("buys at the next open and counts the stop first when one candle hits both", () => {
    const t = followTrade([candle(0, 100, 101, 99, 100), candle(1, 100, 125, 85, 110)], 0, plan)!;
    expect(t.exit).toBe("stop");
    expect(t.r).toBeCloseTo((90 * (1 - FEE) - 100 * (1 + FEE)) / 10);
  });
  it("reports a reached target and ignores running trades", () => {
    expect(followTrade([candle(0, 100, 101, 99, 100), candle(1, 100, 121, 95, 118)], 0, plan)!.exit).toBe("target");
    expect(followTrade([candle(0, 100, 101, 99, 100), candle(1, 100, 105, 95, 104)], 0, plan)).toBe(null);
  });

  it("does not look into the future", () => {
    const all = walk(4242, 3000, 0.0001);
    const cut = 700;
    const full = history(all);
    const early: History = { ...full, closed: full.closed.slice(0, cut + 1), downloaded: { "1d": full.downloaded["1d"]!.filter((c) => c.time + D1 <= full.closed[cut].time + H4) } };
    expect(evaluate(timeMachine(full).at(cut))).toEqual(evaluate(timeMachine(early).at(cut)));
  });

  it("finds no edge in pure noise", () => {
    expect(noise.trades).toBeGreaterThan(100);
    expect(Math.abs(noise.sumR / noise.trades)).toBeLessThan(0.25);
  });
});

describe("chance", () => {
  const none = { trades: 0, wins: 0, sumR: 0, medianHold: null };
  it("without evidence is what luck gives, which loses after fees", () => {
    const e = estimate(none, null, plan);
    expect(e.chance).toBeCloseTo(1 / 3);
    expect(e.expectedR).toBeLessThan(0);
    expect(e.breakEven).toBeGreaterThan(e.chance);
  });
  it("a short lucky streak does not become 100%", () => {
    expect(estimate({ trades: 3, wins: 3, sumR: 6, medianHold: 5 }, null, plan).chance).toBeLessThan(0.5);
  });
});

describe("own buys", () => {
  const p: Position = { id: "a", symbol: "BTCUSDT", base: "BTC", amount: 100, price: 100, boughtAt: 10 * H4, timeframe: "4h", stop: 90, target: 120, setup: null, soldAt: null, soldPrice: null };
  it("computes profit after both fees", () => {
    expect(pnlOf(p, 110).profit).toBeCloseTo(9.78, 2);
    expect(pnlOf(p, 100).profit).toBeLessThan(0);
  });
  it("says hold, take profit or get out", () => {
    const now = 12 * H4;
    expect(advise(p, 105, null, [], now).action).toBe("hold");
    expect(advise(p, 121, null, [], now).action).toBe("sell");
    expect(advise(p, 89, null, [], now).action).toBe("sell");
    expect(advise(p, 105, null, [], p.boughtAt + 61 * H4).action).toBe("sell");
  });
  it("notices a stop that was hit while the site was closed", () => {
    expect(advise(p, 105, null, [candle(11, 100, 101, 88, 99)], 13 * H4).action).toBe("sell");
    expect(advise(p, 105, null, [candle(5, 100, 101, 88, 99)], 13 * H4).action).toBe("hold");
  });
});
