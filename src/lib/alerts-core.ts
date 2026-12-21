import { isMarketType, type MarketType } from "./types";

/** `up`: fire when price rises to/above the target. `down`: when it falls to/below. */
export type AlertDirection = "up" | "down";

/* ---------- Categories (the four group members) ---------- */

export type AlertCategoryId = "blue" | "red" | "green" | "yellow";

export const ALERT_CATEGORY_IDS: readonly AlertCategoryId[] = ["blue", "red", "green", "yellow"] as const;

export interface AlertCategory {
  id: AlertCategoryId;
  name: string;
}

/** Default names. The admin can rename them from the alerts page (stored on the server). */
export const DEFAULT_CATEGORIES: AlertCategory[] = [
  { id: "blue", name: "دسته آبی" },
  { id: "red", name: "دسته قرمز" },
  { id: "green", name: "دسته سبز" },
  { id: "yellow", name: "دسته زرد" },
];

export function isCategoryId(v: unknown): v is AlertCategoryId {
  return typeof v === "string" && (ALERT_CATEGORY_IDS as readonly string[]).includes(v);
}

/* ---------- Alert ---------- */

export interface PriceAlert {
  id: string;
  market: MarketType;
  symbol: string;
  base: string;
  target: number;
  direction: AlertDirection;
  /** Which of the four group categories this alert belongs to. */
  category: AlertCategoryId;
  /** Optional short note from the admin. */
  note: string;
  /** Price when the alert was created (for display). */
  createdPrice: number;
  createdAt: number;
  /** Set when the alert fired. Fired alerts stay in the list until removed. */
  triggeredAt: number | null;
  triggeredPrice: number | null;
}

/** The side the price must cross, decided from where the price is now. */
export function directionFor(target: number, currentPrice: number): AlertDirection {
  return target >= currentPrice ? "up" : "down";
}

/** True once the price has reached or passed the target on the alert's side. */
export function hasCrossed(alert: Pick<PriceAlert, "target" | "direction">, price: number): boolean {
  if (!Number.isFinite(price) || price <= 0) return false;
  return alert.direction === "up" ? price >= alert.target : price <= alert.target;
}

/** Keeps only well-formed alerts. Old alerts without a category fall into the first (blue) one. */
export function validateAlerts(raw: unknown): PriceAlert[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (a) =>
        !!a &&
        typeof a === "object" &&
        typeof a.id === "string" &&
        isMarketType(a.market) &&
        typeof a.symbol === "string" &&
        typeof a.target === "number" &&
        a.target > 0 &&
        (a.direction === "up" || a.direction === "down"),
    )
    .map((a) => ({
      id: a.id,
      market: a.market,
      symbol: a.symbol,
      base: typeof a.base === "string" ? a.base : a.symbol,
      target: a.target,
      direction: a.direction,
      category: isCategoryId(a.category) ? a.category : "blue",
      note: typeof a.note === "string" ? a.note.slice(0, 200) : "",
      createdPrice: typeof a.createdPrice === "number" ? a.createdPrice : Number.NaN,
      createdAt: typeof a.createdAt === "number" ? a.createdAt : Date.now(),
      triggeredAt: typeof a.triggeredAt === "number" ? a.triggeredAt : null,
      triggeredPrice: typeof a.triggeredPrice === "number" ? a.triggeredPrice : null,
    }));
}

/* ---------- Proximity: 5 stages, normalised per coin ---------- */

/**
 * Coins move on very different scales (BTC moves tens of dollars, small coins
 * move fractions of a cent), so neither a dollar distance nor a fixed percent
 * is fair. The distance to the target is measured in units of the coin's own
 * TYPICAL HOURLY MOVE (average high-low range of its recent 1h candles).
 *
 *   stage 1  far          more than 10 typical hourly moves away
 *   stage 2  on the way   5 – 10
 *   stage 3  getting near 2.5 – 5
 *   stage 4  near         1 – 2.5
 *   stage 5  very near    within one typical hourly move  (red light)
 */
export const PROXIMITY_THRESHOLDS = [10, 5, 2.5, 1] as const;

export type ProximityStage = 1 | 2 | 3 | 4 | 5;

export interface Proximity {
  stage: ProximityStage;
  /** Absolute distance to the target in price units. */
  distance: number;
  /** Distance as a percent of the current price. */
  distancePercent: number;
  /** Distance divided by the typical hourly move. */
  moves: number;
  /** false when no volatility was available and a 1% fallback unit was used. */
  normalised: boolean;
}

/** Used only when the hourly volatility of a coin is not known yet. */
export const FALLBACK_UNIT_PERCENT = 1;

export function stageForMoves(rawMoves: number): ProximityStage {
  const [t1, t2, t3, t4] = PROXIMITY_THRESHOLDS;
  // Round away floating-point noise (0.05 - 0.0496 is not exactly 0.0004).
  const moves = Math.round(rawMoves * 1e6) / 1e6;
  if (moves > t1) return 1;
  if (moves > t2) return 2;
  if (moves > t3) return 3;
  if (moves > t4) return 4;
  return 5;
}

/**
 * @param hourlyMove typical hourly price range of this coin (same units as price), or null if unknown.
 * Returns null when there is no usable price.
 */
export function proximityOf(
  alert: Pick<PriceAlert, "target" | "direction">,
  price: number,
  hourlyMove: number | null | undefined,
): Proximity | null {
  if (!Number.isFinite(price) || price <= 0) return null;
  const distance = Math.max(0, alert.direction === "up" ? alert.target - price : price - alert.target);
  const normalised = !!hourlyMove && Number.isFinite(hourlyMove) && hourlyMove > 0;
  const unit = normalised ? (hourlyMove as number) : (price * FALLBACK_UNIT_PERCENT) / 100;
  const moves = distance / unit;
  return {
    stage: stageForMoves(moves),
    distance,
    distancePercent: (distance / price) * 100,
    moves,
    normalised,
  };
}

export const STAGE_LABEL: Record<ProximityStage, string> = {
  1: "دور",
  2: "در مسیر",
  3: "در حال نزدیک شدن",
  4: "نزدیک",
  5: "خیلی نزدیک",
};

/* ---------- API payload ---------- */

export interface AlertsResponse {
  version: number;
  categories: AlertCategory[];
  alerts: PriceAlert[];
  /** Typical hourly move per `market:symbol` (null while unknown). */
  hourlyMoves: Record<string, number | null>;
}
