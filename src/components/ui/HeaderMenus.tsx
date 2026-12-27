"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BellIcon } from "@/components/alerts/AlertButton";
import { STAGE_STYLE } from "@/components/alerts/AlertBits";
import type { ProximityStage } from "@/lib/alerts-core";
import { useFavorites } from "@/lib/favorites";
import { priceKey, proximityFor, useAlertPrices, useAlerts, useHourlyMoves } from "@/lib/my-alerts";

export function StarIcon({ className = "h-4 w-4", filled = false }: { className?: string; filled?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2">
      <path
        d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Header button → /favorites page. */
export function FavoritesMenu() {
  const favorites = useFavorites();
  const active = usePathname() === "/favorites";
  return (
    <Link
      href="/favorites"
      aria-label="علاقه‌مندی‌ها"
      className={`flex h-9 items-center gap-1.5 rounded-xl border px-2.5 text-sm sm:px-3 font-semibold transition ${
        active ? "border-amber-400/40 bg-amber-400/10 text-amber-200" : "border-white/10 bg-white/[0.03] text-slate-300 hover:text-white"
      }`}
    >
      <StarIcon className="h-4 w-4 text-amber-300" filled={favorites.length > 0} />
      <span className="hidden md:inline">علاقه‌مندی‌ها</span>
      {favorites.length > 0 && <span className="num rounded-md bg-white/10 px-1.5 text-[11px]">{favorites.length}</span>}
    </Link>
  );
}

/** Header button → /alerts page. The badge takes the colour of the closest alert (5 stages). */
export function AlertsMenu() {
  const alerts = useAlerts();
  const hourlyMoves = useHourlyMoves();
  const prices = useAlertPrices();
  const active = usePathname() === "/alerts";
  const open = alerts.filter((a) => a.triggeredAt == null);
  let top: ProximityStage | 0 = 0;
  for (const a of open) {
    const p = proximityFor(a, prices[priceKey(a.market, a.symbol)], hourlyMoves);
    if (p && p.stage > top) top = p.stage;
  }

  return (
    <Link
      href="/alerts"
      className={`relative flex h-9 items-center gap-1.5 rounded-xl border px-2.5 text-sm sm:px-3 font-semibold transition ${
        active ? "border-amber-400/40 bg-amber-400/10 text-amber-200" : "border-white/10 bg-white/[0.03] text-slate-300 hover:text-white"
      }`}
      title="هشدارهای قیمت من"
      aria-label="هشدارهای قیمت من"
    >
      <BellIcon className={`h-4 w-4 ${top ? STAGE_STYLE[top].text : ""}`} filled={open.length > 0} />
      <span className="hidden md:inline">هشدارها</span>
      {open.length > 0 && (
        <span
          className={`num grid h-4 min-w-4 place-items-center rounded-full px-1 text-[10px] font-bold ${
            top ? `${STAGE_STYLE[top].light} ${top >= 4 ? "text-white" : "text-black"}` : "bg-amber-400 text-black"
          } ${top === 5 ? "light-pulse" : ""}`}
        >
          {open.length}
        </span>
      )}
    </Link>
  );
}
