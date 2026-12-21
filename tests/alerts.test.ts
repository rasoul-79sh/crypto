import { describe, expect, it } from "vitest";
import { directionFor, hasCrossed, proximityOf, stageForMoves, validateAlerts } from "../src/lib/alerts-core";
import { logoTicker } from "../src/components/ui/CoinLogo";

describe("price alerts", () => {
  it("picks the side from the current price", () => {
    expect(directionFor(110, 100)).toBe("up");
    expect(directionFor(90, 100)).toBe("down");
  });

  it("fires only after the target is reached on its side", () => {
    const up = { target: 110, direction: "up" as const };
    expect(hasCrossed(up, 109.99)).toBe(false);
    expect(hasCrossed(up, 110)).toBe(true);
    expect(hasCrossed(up, 125)).toBe(true);
    const down = { target: 90, direction: "down" as const };
    expect(hasCrossed(down, 90.01)).toBe(false);
    expect(hasCrossed(down, 85)).toBe(true);
    expect(hasCrossed(down, Number.NaN)).toBe(false);
    expect(hasCrossed(down, 0)).toBe(false);
  });

  it("drops malformed stored alerts", () => {
    expect(validateAlerts("x")).toEqual([]);
    expect(validateAlerts([{ id: "a", market: "spot", symbol: "BTCUSDT", target: -1, direction: "up" }])).toEqual([]);
    expect(validateAlerts([{ id: "a", market: "spot", symbol: "BTCUSDT", target: 1, direction: "up" }])).toHaveLength(1);
  });
});

describe("shared alert categories", () => {
  it("puts old alerts without a category into blue and keeps valid ones", () => {
    const [a] = validateAlerts([{ id: "a", market: "spot", symbol: "BTCUSDT", target: 1, direction: "up" }]);
    expect(a.category).toBe("blue");
    const [b] = validateAlerts([{ id: "b", market: "futures", symbol: "X", target: 1, direction: "down", category: "yellow" }]);
    expect(b.category).toBe("yellow");
    const [c] = validateAlerts([{ id: "c", market: "spot", symbol: "X", target: 1, direction: "up", category: "purple" }]);
    expect(c.category).toBe("blue");
  });
});

describe("alert proximity (5 stages)", () => {
  it("maps distance in hourly moves to stages", () => {
    expect(stageForMoves(30)).toBe(1);
    expect(stageForMoves(10.01)).toBe(1);
    expect(stageForMoves(10)).toBe(2);
    expect(stageForMoves(5)).toBe(3);
    expect(stageForMoves(2.5)).toBe(4);
    expect(stageForMoves(1)).toBe(5);
    expect(stageForMoves(0)).toBe(5);
  });

  it("is fair across very different price scales", () => {
    // BTC: target $400 away, typical hourly move $400  -> 1 move  -> stage 5
    const btc = proximityOf({ target: 100_400, direction: "up" }, 100_000, 400)!;
    // Small coin: target 0.0004 away, hourly move 0.0004 -> 1 move -> stage 5
    const small = proximityOf({ target: 0.0496, direction: "down" }, 0.05, 0.0004)!;
    expect(btc.stage).toBe(5);
    expect(small.stage).toBe(5);
    // Same dollar gap means nothing on its own: $400 away on a coin that moves $10/h is far.
    expect(proximityOf({ target: 1_400, direction: "up" }, 1_000, 10)!.stage).toBe(1);
  });

  it("falls back to a 1% unit when volatility is unknown", () => {
    const p = proximityOf({ target: 103, direction: "up" }, 100, null)!;
    expect(p.normalised).toBe(false);
    expect(p.moves).toBeCloseTo(3);
    expect(p.stage).toBe(3);
  });

  it("treats a crossed target as distance 0 and ignores bad prices", () => {
    expect(proximityOf({ target: 90, direction: "down" }, 85, 1)!.distance).toBe(0);
    expect(proximityOf({ target: 90, direction: "down" }, Number.NaN, 1)).toBeNull();
  });
});

describe("coin logos", () => {
  it("strips contract multipliers", () => {
    expect(logoTicker("1000PEPE")).toBe("pepe");
    expect(logoTicker("BTC")).toBe("btc");
  });
});
