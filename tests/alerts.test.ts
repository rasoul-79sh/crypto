import { describe, expect, it } from "vitest";
import { directionFor, hasCrossed, validateAlerts } from "../src/lib/alerts-core";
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

describe("coin logos", () => {
  it("strips contract multipliers", () => {
    expect(logoTicker("1000PEPE")).toBe("pepe");
    expect(logoTicker("BTC")).toBe("btc");
  });
});
