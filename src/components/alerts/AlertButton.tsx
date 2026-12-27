"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { CoinAvatar } from "@/components/ui/CoinLogo";
import {
  directionFor,
  requestNotificationPermission,
  unlockAudio,
  type ProximityStage,
} from "@/lib/alerts";
import { formatPrice } from "@/lib/format";
import { createAlert, deleteAlert, proximityFor, useAlerts, useHourlyMoves } from "@/lib/my-alerts";
import type { MarketType } from "@/lib/types";
import { ProximityMeter, STAGE_STYLE } from "./AlertBits";

interface CoinRef {
  market: MarketType;
  symbol: string;
  base: string;
  price: number;
  tickSize?: number;
}

export function BellIcon({ className = "h-4 w-4", filled = false }: { className?: string; filled?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2">
      <path d="M18 8a6 6 0 10-12 0c0 7-3 9-3 9h18s-3-2-3-9" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M13.73 21a2 2 0 01-3.46 0" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Parses user input, accepting Persian digits and thousands separators. */
export function parsePriceInput(value: string): number {
  return Number(value.replace(/[,٬\s]/g, "").replace(/٫/g, ".").replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))));
}

/** Bell button for one coin. Its colour shows how close the nearest active alert is (5 stages). */
export function AlertButton({ coin, size = "sm" }: { coin: CoinRef; size?: "sm" | "lg" }) {
  const alerts = useAlerts();
  const hourlyMoves = useHourlyMoves();
  const [open, setOpen] = useState(false);
  const mine = useMemo(
    () => alerts.filter((a) => a.market === coin.market && a.symbol === coin.symbol && a.triggeredAt == null),
    [alerts, coin.market, coin.symbol],
  );
  let top: ProximityStage | 0 = 0;
  for (const a of mine) {
    const p = proximityFor(a, coin.price, hourlyMoves);
    if (p && p.stage > top) top = p.stage;
  }
  const active = mine.length;

  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen(true);
        }}
        title={active ? `${active} هشدار فعال` : "هشدار قیمت"}
        aria-label="هشدار قیمت"
        className={`relative grid place-items-center rounded-lg transition ${
          size === "lg" ? "h-10 w-10 border border-white/10" : "h-9 w-9 md:h-7 md:w-7"
        } ${active ? `${top ? STAGE_STYLE[top].text : "text-amber-300"} hover:bg-white/5` : "text-slate-500 hover:bg-white/5 hover:text-white"}`}
      >
        <BellIcon className={size === "lg" ? "h-5 w-5" : "h-4 w-4"} filled={active > 0} />
        {active > 0 && (
          <span
            className={`num absolute -right-0.5 -top-0.5 grid h-3.5 min-w-3.5 place-items-center rounded-full px-0.5 text-[9px] font-bold text-black ${
              top ? STAGE_STYLE[top].light : "bg-amber-400"
            } ${top === 5 ? "light-pulse text-white" : ""}`}
          >
            {active}
          </span>
        )}
      </button>
      {open && <AlertDialog coin={coin} onClose={() => setOpen(false)} />}
    </>
  );
}

function AlertDialog({ coin, onClose }: { coin: CoinRef; onClose: () => void }) {
  const hourlyMoves = useHourlyMoves();
  const alerts = useAlerts().filter((a) => a.market === coin.market && a.symbol === coin.symbol);
  const [value, setValue] = useState(() => (Number.isFinite(coin.price) ? formatPrice(coin.price, coin.tickSize).replace(/,/g, "") : ""));
  const [note, setNote] = useState("");
  const [perm, setPerm] = useState<string | null>(null);
  const target = parsePriceInput(value);
  const valid = Number.isFinite(target) && target > 0;
  const dir = valid && Number.isFinite(coin.price) ? directionFor(target, coin.price) : null;
  const diff = valid && coin.price > 0 ? ((target - coin.price) / coin.price) * 100 : null;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid || !Number.isFinite(coin.price)) return;
    unlockAudio();
    createAlert({ market: coin.market, symbol: coin.symbol, base: coin.base, target, note, currentPrice: coin.price });
    setNote("");
    const p = await requestNotificationPermission();
    setPerm(p === "granted" ? null : p);
  };

  return createPortal(
    <div className="fixed inset-0 z-50 grid place-items-end bg-black/70 p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:place-items-center sm:p-4" onMouseDown={onClose}>
      <div
        dir="rtl"
        className="max-h-[85dvh] w-full border border-white/10 bg-[#0c1221] max-w-lg overflow-y-auto rounded-2xl p-5 text-right shadow-2xl"
        onMouseDown={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="flex items-center gap-3">
          <CoinAvatar base={coin.base} size={36} />
          <div className="flex-1">
            <p className="font-bold text-white">هشدار قیمت {coin.base}</p>
            <p className="text-xs text-slate-400">
              قیمت فعلی: <span className="num text-slate-200">{formatPrice(coin.price, coin.tickSize)}</span>
            </p>
          </div>
          <button onClick={onClose} className="rounded-md px-2 py-1 text-slate-400 hover:bg-white/10 hover:text-white" aria-label="بستن">
            ✕
          </button>
        </div>

        <form onSubmit={submit} className="mt-4 space-y-3">
            <div>
              <label className="mb-1.5 block text-xs text-slate-400">وقتی قیمت به این عدد رسید خبر بده:</label>
              <input
                autoFocus
                dir="ltr"
                inputMode="decimal"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                className="num w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-white outline-none focus:border-amber-400/50"
              />
              {dir && diff != null && (
                <p className={`mt-1 text-xs ${dir === "up" ? "text-emerald-400" : "text-rose-400"}`}>
                  {dir === "up" ? "▲ وقتی قیمت به بالای این عدد برسد" : "▼ وقتی قیمت به زیر این عدد برسد"}
                  <span className="num mr-1 text-slate-500">({diff >= 0 ? "+" : ""}{diff.toFixed(2)}%)</span>
                </p>
              )}
            </div>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={200}
              placeholder="یادداشت (اختیاری) — مثلاً «مقاومت ۴ ساعته»"
              className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none placeholder:text-slate-500 focus:border-white/30"
            />
            <button
              type="submit"
              disabled={!valid}
              className="w-full rounded-xl bg-amber-400 py-2.5 text-sm font-bold text-black transition hover:bg-amber-300 disabled:opacity-40"
            >
              افزودن هشدار
            </button>
            {perm === "denied" && <p className="text-xs text-rose-300">اجازه نوتیفیکیشن مرورگر داده نشده؛ هشدار با صدا و پیام داخل صفحه اعلام می‌شود.</p>}
          </form>

        {alerts.length > 0 && (
          <ul className="mt-4 space-y-1.5 border-t border-white/5 pt-3">
            {alerts.map((a) => {
              const prox = a.triggeredAt ? null : proximityFor(a, coin.price, hourlyMoves);
              return (
                <li key={a.id} className="flex items-center gap-2 rounded-lg bg-white/[0.03] px-3 py-2 text-sm">
                  <span className={a.triggeredAt ? "text-slate-500 line-through" : a.direction === "up" ? "text-emerald-300" : "text-rose-300"}>
                    {a.direction === "up" ? "▲" : "▼"} <span className="num">{formatPrice(a.target, coin.tickSize)}</span>
                  </span>
                  <span className="mr-auto">{a.triggeredAt ? <span className="text-[11px] text-slate-500">فعال شد ✓</span> : <ProximityMeter proximity={prox} compact />}</span>
                  <button onClick={() => deleteAlert(a.id)} className="rounded-md px-2 text-xs text-slate-400 hover:bg-rose-500/15 hover:text-rose-300">
                    حذف
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <Link href="/alerts" onClick={onClose} className="mt-3 inline-block text-xs text-sky-400 hover:underline">
          همه هشدارهای من ←
        </Link>
      </div>
    </div>,
    document.body,
  );
}
