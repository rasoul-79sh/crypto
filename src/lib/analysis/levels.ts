import type { Candle, LevelsResult, PriceZone, SwingPoint, ZoneKind } from "./types";

interface Cluster {
  points: SwingPoint[];
  sum: number;
}

/**
 * Detects support / resistance zones.
 *
 * 1. Every fractal swing high and swing low is a candidate reaction price.
 * 2. Candidates closer than `mergeTolerance` are merged into one cluster
 *    (single-linkage on sorted prices, bounded by distance to the cluster mean).
 * 3. Each cluster becomes a zone [min, max] (padded to a minimum height).
 *    Overlapping zones are merged again.
 * 4. Zones are scored by number of pivots, separate re-tests by price and recency.
 *    Weak zones (a single pivot never re-tested) are discarded.
 * 5. Zones above the last close are resistance, below are support. A zone the
 *    price is currently inside is classified by which side of its centre price is.
 * 6. The nearest `maxPerSide` zones on each side are returned.
 */
export function detectLevels(
  candles: Candle[],
  swings: SwingPoint[],
  mergeTolerance: number,
  maxPerSide: number,
): LevelsResult {
  if (candles.length === 0 || swings.length === 0 || !(mergeTolerance > 0)) {
    return { supports: [], resistances: [] };
  }
  const lastClose = candles[candles.length - 1].close;

  // --- 1+2: cluster swing prices ---
  const sorted = [...swings].sort((a, b) => a.price - b.price);
  const clusters: Cluster[] = [];
  for (const p of sorted) {
    const current = clusters[clusters.length - 1];
    if (current) {
      const mean = current.sum / current.points.length;
      const lastPrice = current.points[current.points.length - 1].price;
      if (p.price - lastPrice <= mergeTolerance && p.price - mean <= mergeTolerance * 1.5) {
        current.points.push(p);
        current.sum += p.price;
        continue;
      }
    }
    clusters.push({ points: [p], sum: p.price });
  }

  // --- 3: clusters to zones, with a minimum visible height ---
  const minHeight = mergeTolerance * 0.6;
  type RawZone = { low: number; high: number; points: SwingPoint[] };
  let zones: RawZone[] = clusters.map((c) => {
    let low = Math.min(...c.points.map((p) => p.price));
    let high = Math.max(...c.points.map((p) => p.price));
    if (high - low < minHeight) {
      const mid = (high + low) / 2;
      low = mid - minHeight / 2;
      high = mid + minHeight / 2;
    }
    return { low, high, points: c.points };
  });
  zones.sort((a, b) => a.low - b.low);
  const mergedZones: RawZone[] = [];
  for (const z of zones) {
    const prev = mergedZones[mergedZones.length - 1];
    if (prev && z.low <= prev.high) {
      prev.high = Math.max(prev.high, z.high);
      prev.points.push(...z.points);
    } else {
      mergedZones.push({ ...z, points: [...z.points] });
    }
  }
  zones = mergedZones;

  // --- 4: score ---
  const n = candles.length;
  const scored: PriceZone[] = [];
  for (const z of zones) {
    const firstIdx = Math.min(...z.points.map((p) => p.index));
    const pivotIdx = new Set(z.points.map((p) => p.index));
    let touches = 0;
    let inside = false;
    let lastTouchIdx = Math.max(...z.points.map((p) => p.index));
    for (let i = firstIdx + 1; i < n; i++) {
      const c = candles[i];
      const intersects = c.low <= z.high && c.high >= z.low;
      if (intersects && !inside && !pivotIdx.has(i)) {
        touches++;
        lastTouchIdx = Math.max(lastTouchIdx, i);
      }
      inside = intersects;
    }
    const swingCount = new Set(z.points.map((p) => p.index)).size;
    if (swingCount < 2 && touches < 2) continue; // not confirmed by price

    const recency = lastTouchIdx / Math.max(1, n - 1); // 0..1
    const strength = swingCount * 2 + Math.min(touches, 10) * 0.5 + recency * 2;
    const center = (z.low + z.high) / 2;

    let kind: ZoneKind;
    if (z.low > lastClose) kind = "resistance";
    else if (z.high < lastClose) kind = "support";
    else kind = lastClose >= center ? "support" : "resistance";

    const edge = kind === "resistance" ? Math.max(z.low, lastClose) : Math.min(z.high, lastClose);
    const distancePercent = (Math.abs(edge - lastClose) / lastClose) * 100;

    scored.push({
      id: `${kind}-${z.low.toPrecision(8)}-${z.high.toPrecision(8)}`,
      kind,
      low: z.low,
      high: z.high,
      center,
      swingCount,
      touches,
      strength: Number(strength.toFixed(2)),
      startTime: candles[firstIdx].time,
      lastTouchTime: candles[lastTouchIdx].time,
      distancePercent: Number(distancePercent.toFixed(3)),
    });
  }

  // --- 5+6: split and keep the nearest zones per side ---
  const byDistance = (a: PriceZone, b: PriceZone) =>
    a.distancePercent - b.distancePercent || b.strength - a.strength;
  return {
    supports: scored.filter((z) => z.kind === "support").sort(byDistance).slice(0, maxPerSide),
    resistances: scored.filter((z) => z.kind === "resistance").sort(byDistance).slice(0, maxPerSide),
  };
}
