import { isMarketType, type MarketType } from "./types";

/** `up`: fire when price rises to/above the target. `down`: when it falls to/below. */
export type AlertDirection = "up" | "down";

export interface PriceAlert {
  id: string;
  market: MarketType;
  symbol: string;
  base: string;
  target: number;
  direction: AlertDirection;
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

export function validateAlerts(raw: unknown): PriceAlert[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (a): a is PriceAlert =>
      !!a &&
      typeof a === "object" &&
      typeof a.id === "string" &&
      isMarketType(a.market) &&
      typeof a.symbol === "string" &&
      typeof a.target === "number" &&
      a.target > 0 &&
      (a.direction === "up" || a.direction === "down"),
  );
}
