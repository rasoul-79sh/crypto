import "server-only";
import { averageRange } from "@/lib/analysis/swings";
import { TtlCache } from "@/lib/cache";
import type { MarketType } from "@/lib/types";
import { getKlines } from "./klines";

/**
 * Typical hourly move of a coin = average high-low range of its last 48
 * closed 1h candles. Used to turn "distance to the alert price" into a
 * scale that is fair for every coin, whatever its price.
 */
const HOURS = 48;
const TTL = 20 * 60_000;
const cache = new TtlCache<number | null>(1_000);

export function hourlyMoveKey(market: MarketType, symbol: string) {
  return `${market}:${symbol}`;
}

async function load(market: MarketType, symbol: string): Promise<number | null> {
  const k = await getKlines(market, symbol, "1h", { limit: 60 });
  const closed = k.closed.slice(-HOURS);
  if (closed.length < 12) return null;
  const r = averageRange(closed, HOURS);
  return Number.isFinite(r) && r > 0 ? r : null;
}

/**
 * Returns what is cached right now and starts loading anything missing in
 * the background, so API responses never wait on Toobit for this.
 */
export function peekHourlyMoves(items: { market: MarketType; symbol: string }[]): Record<string, number | null> {
  const out: Record<string, number | null> = {};
  for (const { market, symbol } of items) {
    const key = hourlyMoveKey(market, symbol);
    if (key in out) continue;
    const hit = cache.get(key);
    if (hit !== undefined) {
      out[key] = hit;
      continue;
    }
    out[key] = null;
    void cache
      .getOrLoad(key, async () => ({ value: await load(market, symbol), ttlMs: TTL }))
      .catch(() => {
        // Toobit unavailable: stays unknown, the client falls back to a percent scale.
      });
  }
  return out;
}
