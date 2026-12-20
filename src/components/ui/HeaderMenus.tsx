"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { BellIcon } from "@/components/alerts/AlertButton";
import { useLiveTickers } from "@/hooks/useLiveTickers";
import { clearTriggeredAlerts, removeAlert, useAlerts } from "@/lib/alerts";
import { removeFavorite, useFavorites } from "@/lib/favorites";
import { formatPercent, formatPrice } from "@/lib/format";
import { CoinAvatar } from "./CoinLogo";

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

function useDropdown() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return { open, setOpen, ref };
}

const MARKET_TAG = { spot: "SPOT", futures: "FUT" } as const;

export function FavoritesMenu() {
  const favorites = useFavorites();
  const { open, setOpen, ref } = useDropdown();

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        className={`flex h-9 items-center gap-1.5 rounded-xl border px-3 text-sm font-semibold transition ${
          open ? "border-amber-400/40 bg-amber-400/10 text-amber-200" : "border-white/10 bg-white/[0.03] text-slate-300 hover:text-white"
        }`}
        aria-expanded={open}
      >
        <StarIcon className="h-4 w-4 text-amber-300" filled={favorites.length > 0} />
        <span className="hidden sm:inline">علاقه‌مندی‌ها</span>
        {favorites.length > 0 && <span className="num rounded-md bg-white/10 px-1.5 text-[11px]">{favorites.length}</span>}
      </button>
      {open && <FavoritesPanel onNavigate={() => setOpen(false)} />}
    </div>
  );
}

function FavoritesPanel({ onNavigate }: { onNavigate: () => void }) {
  const favorites = useFavorites();
  const symbols = useMemo(() => [...new Set(favorites.map((f) => f.symbol))], [favorites]);
  const live = useLiveTickers(symbols);

  return (
    <div className="glass absolute left-0 top-11 z-40 w-[min(340px,calc(100vw-2rem))] rounded-2xl p-2 shadow-2xl shadow-black/60">
      <p className="px-2 pb-2 pt-1 text-xs font-semibold text-slate-400">لیست علاقه‌مندی‌ها</p>
      {favorites.length === 0 ? (
        <p className="px-2 pb-3 text-sm leading-6 text-slate-500">هنوز ارزی اضافه نکرده‌اید. روی ستاره ☆ کنار هر ارز در جدول بزنید.</p>
      ) : (
        <ul className="max-h-[60vh] overflow-y-auto">
          {favorites.map((f) => {
            const t = live[f.symbol];
            return (
              <li key={`${f.market}:${f.symbol}`} className="group flex items-center gap-2 rounded-xl px-2 py-1.5 hover:bg-white/5">
                <Link href={`/${f.market}/${encodeURIComponent(f.symbol)}`} onClick={onNavigate} className="flex min-w-0 flex-1 items-center gap-2.5">
                  <CoinAvatar base={f.base} size={28} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <b className="text-sm text-white">{f.base}</b>
                      <span className={`rounded px-1 text-[9px] font-bold ${f.market === "spot" ? "bg-sky-500/15 text-sky-300" : "bg-violet-500/15 text-violet-300"}`}>
                        {MARKET_TAG[f.market]}
                      </span>
                    </span>
                    <span className="block truncate text-[11px] text-slate-500">{f.name}</span>
                  </span>
                  <span className="text-left">
                    <span className="num block text-xs text-slate-200">{t ? formatPrice(t.price) : "…"}</span>
                    {t && (
                      <span className={`num block text-[10px] ${t.changePercent >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                        {formatPercent(t.changePercent)}
                      </span>
                    )}
                  </span>
                </Link>
                <button
                  onClick={() => removeFavorite(f.market, f.symbol)}
                  className="rounded-md px-1.5 text-xs text-slate-500 opacity-0 transition hover:bg-rose-500/15 hover:text-rose-300 group-hover:opacity-100"
                  title="حذف از علاقه‌مندی‌ها"
                  aria-label="حذف"
                >
                  ✕
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function AlertsMenu() {
  const alerts = useAlerts();
  const { open, setOpen, ref } = useDropdown();
  const active = alerts.filter((a) => a.triggeredAt == null).length;
  const fired = alerts.length - active;

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        className={`relative grid h-9 w-9 place-items-center rounded-xl border transition ${
          open ? "border-amber-400/40 bg-amber-400/10 text-amber-200" : "border-white/10 bg-white/[0.03] text-slate-300 hover:text-white"
        }`}
        title="هشدارهای قیمت"
        aria-expanded={open}
      >
        <BellIcon className="h-4 w-4" filled={active > 0} />
        {active > 0 && (
          <span className="num absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-amber-400 px-1 text-[10px] font-bold text-black">
            {active}
          </span>
        )}
      </button>
      {open && (
        <div className="glass absolute left-0 top-11 z-40 w-[min(340px,calc(100vw-2rem))] rounded-2xl p-2 shadow-2xl shadow-black/60">
          <div className="flex items-center justify-between px-2 pb-2 pt-1">
            <p className="text-xs font-semibold text-slate-400">هشدارهای قیمت</p>
            {fired > 0 && (
              <button onClick={clearTriggeredAlerts} className="text-[11px] text-slate-500 hover:text-white">
                پاک کردن فعال‌شده‌ها
              </button>
            )}
          </div>
          {alerts.length === 0 ? (
            <p className="px-2 pb-3 text-sm leading-6 text-slate-500">هشداری ندارید. روی زنگوله 🔔 کنار هر ارز بزنید و قیمت مورد نظر را وارد کنید.</p>
          ) : (
            <ul className="max-h-[60vh] overflow-y-auto">
              {alerts.map((a) => (
                <li key={a.id} className="flex items-center gap-2 rounded-xl px-2 py-1.5 hover:bg-white/5">
                  <Link href={`/${a.market}/${encodeURIComponent(a.symbol)}`} onClick={() => setOpen(false)} className="flex flex-1 items-center gap-2.5">
                    <CoinAvatar base={a.base} size={26} />
                    <b className="text-sm text-white">{a.base}</b>
                    <span className="text-[9px] font-bold text-slate-500">{MARKET_TAG[a.market]}</span>
                    <span className={`num mr-auto text-xs ${a.triggeredAt ? "text-slate-500 line-through" : a.direction === "up" ? "text-emerald-300" : "text-rose-300"}`}>
                      {a.direction === "up" ? "▲" : "▼"} {formatPrice(a.target)}
                    </span>
                  </Link>
                  <span className="text-[10px] text-slate-500">{a.triggeredAt ? "✓" : ""}</span>
                  <button onClick={() => removeAlert(a.id)} className="rounded-md px-1.5 text-xs text-slate-500 hover:bg-rose-500/15 hover:text-rose-300" aria-label="حذف">
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
