import { describe, expect, it } from "vitest";
import { detectReversals, freshBullish } from "@/lib/analysis/reversals";
import type { Candle } from "@/lib/types";

const H = 3_600_000;
type Ohlc = [open: number, high: number, low: number, close: number];

/** 20 flat candles, then 10 falling ones from 100 to 90 (each 1.0 body, ~1.4 range). */
const flat: Ohlc[] = Array.from({ length: 20 }, (_, i) => (i % 2 ? [100, 100.7, 99.3, 100.2] : [100.2, 100.7, 99.3, 100]));
const fall: Ohlc[] = Array.from({ length: 10 }, (_, i) => [100 - i, 100.2 - i, 98.8 - i, 99 - i]);
const rise: Ohlc[] = Array.from({ length: 6 }, (_, i) => [90 + i, 91.2 + i, 89.8 + i, 91 + i]);

const make = (rows: Ohlc[]): Candle[] =>
  rows.map(([open, high, low, close], i) => ({ time: i * H, open, high, low, close, volume: 10 }));
const flip = (rows: Ohlc[]): Ohlc[] => rows.map(([o, h, l, c]) => [200 - o, 200 - l, 200 - h, 200 - c]);

const pin: Ohlc = [89.9, 90.2, 87.5, 90];
const engulf: Ohlc[] = [[90, 90.1, 89.2, 89.4], [89.3, 91, 89.1, 90.8]];

describe("reversal candles", () => {
  it("finds a pin bar after a fall and sees that it worked", () => {
    const s = detectReversals(make([...flat, ...fall, pin, ...rise]));
    expect(s.length).toBe(1);
    expect(s[0].pattern).toBe("pin");
    expect(s[0].direction).toBe("up");
    expect(s[0].index).toBe(30);
    expect(s[0].status).toBe("worked");
  });

  it("finds a bullish engulfing that covers two candles", () => {
    const low: Ohlc[] = [[90, 90.1, 88.5, 89.4], [89.3, 91, 88.4, 90.8]];
    const s = detectReversals(make([...flat, ...fall, ...low]));
    expect(s.at(-1)?.pattern).toBe("engulfing");
    expect(s.at(-1)?.startTime).toBe(30 * H);
    expect(s.at(-1)?.status).toBe("pending");
  });

  it("finds a morning star", () => {
    const star: Ohlc[] = [[90, 90.2, 87.8, 88], [87.9, 88.3, 87.5, 88.1], [88.2, 89.8, 88, 89.6]];
    expect(detectReversals(make([...flat, ...fall, ...star])).at(-1)?.pattern).toBe("star");
  });

  it("ignores the same shapes when there was no move before them", () => {
    const flatPin: Ohlc = [99.9, 100.2, 98, 100];
    expect(detectReversals(make([...flat, ...flat, flatPin, ...flat])).length).toBe(0);
  });

  it("ignores an engulfing that is not at the low of the move", () => {
    const s = detectReversals(make([...flat, ...fall, [90, 90.2, 86, 87], [87, 90.2, 86.9, 90], ...engulf]));
    expect(s.some((x) => x.index === 33)).toBe(false);
  });

  it("marks a pattern as failed when a candle closes below it", () => {
    const s = detectReversals(make([...flat, ...fall, pin, [90, 90.1, 86, 86.5]]));
    expect(s.find((x) => x.index === 30)?.status).toBe("failed");
  });

  it("mirrors everything for bearish patterns", () => {
    const s = detectReversals(make(flip([...flat, ...fall, pin, ...rise])));
    expect(s.length).toBe(1);
    expect(s[0].direction).toBe("down");
    expect(s[0].status).toBe("worked");
  });

  it("never changes a found pattern when later candles arrive (no look-ahead)", () => {
    const all = make([...flat, ...fall, pin, ...rise]);
    const early = detectReversals(all.slice(0, 31))[0];
    const late = detectReversals(all)[0];
    expect(early.time).toBe(late.time);
    expect(early.pattern).toBe(late.pattern);
  });

  it("flags only fresh bullish patterns for the coin list", () => {
    const rows = [...flat, ...fall, pin];
    expect(freshBullish(make(rows))?.pattern).toBe("pin");
    expect(freshBullish(make([...rows, ...rise]))).toBe(null);
  });
});
