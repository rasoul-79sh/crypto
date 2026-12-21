"use client";

import Link from "next/link";
import { memo, useEffect, useRef, useState } from "react";
import { formatCompact, formatPercent, formatPrice } from "@/lib/format";
import type { ScanItem } from "@/lib/scan-types";
import type { MarketSummary, MarketType, Timeframe } from "@/lib/types";
import { AlertButton } from "@/components/alerts/AlertButton";
import { CoinAvatar } from "@/components/ui/CoinLogo";
import { StarIcon } from "@/components/ui/HeaderMenus";
import { TrendBadge } from "@/components/ui/TrendBadge";
import { toggleFavorite, useFavoriteKeys, favoriteKey } from "@/lib/favorites";

export { CoinAvatar };

/** Timeframes shown as their own trend column. */
export const TREND_COLUMNS = ["1h", "4h", "1d"] as const satisfies readonly Timeframe[];
export type TrendColumnTf = (typeof TREND_COLUMNS)[number];
const TREND_COLUMN_LABEL: Record<TrendColumnTf, string> = { "1h": "روند ۱ ساعته", "4h": "روند ۴ ساعته", "1d": "روند روزانه" };

export interface CoinRow extends MarketSummary {
  livePrice: number;
  liveChange: number;
  liveQuoteVolume: number;
  isLive: boolean;
  /** Analysis of the timeframe picked in the selector (drives filters and stats). */
  scan: ScanItem | undefined;
  /** Trend per fixed timeframe column. */
  trends: Record<TrendColumnTf, ScanItem | undefined>;
}

export function CoinTable({
  rows,
  market,
  timeframe,
  onVisibleSymbolsChange,
}: {
  rows: CoinRow[];
  market: MarketType;
  timeframe: Timeframe;
  /** Called with the symbols of the rows currently on screen (used to stream live prices only for those). */
  onVisibleSymbolsChange?: (symbols: string[]) => void;
}) {
  const favKeys = useFavoriteKeys();
  const tbodyRef = useVisibleRows(rows, onVisibleSymbolsChange);
  if (rows.length === 0) {
    return <p className="p-10 text-center text-sm text-slate-500">ارزی با این مشخصات پیدا نشد.</p>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[980px] text-sm">
        <thead>
          <tr className="text-right text-xs text-slate-500">
            <th className="px-4 py-3 font-medium">#</th>
            <th className="px-4 py-3 font-medium">ارز</th>
            <th className="px-4 py-3 font-medium">قیمت لحظه‌ای</th>
            <th className="px-4 py-3 font-medium">تغییر ۲۴h</th>
            <th className="px-4 py-3 font-medium">حجم ۲۴h (USDT)</th>
            {TREND_COLUMNS.map((tf) => (
              <th key={tf} className="px-4 py-3 font-medium">
                {TREND_COLUMN_LABEL[tf]}
              </th>
            ))}
            <th className="px-4 py-3" />
          </tr>
        </thead>
        <tbody ref={tbodyRef}>
          {rows.map((r) => (
            <Row key={r.symbol} row={r} market={market} timeframe={timeframe} isFavorite={favKeys.has(favoriteKey(market, r.symbol))} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

const Row = memo(function Row({
  row,
  market,
  timeframe,
  isFavorite,
}: {
  row: CoinRow;
  market: MarketType;
  timeframe: Timeframe;
  isFavorite: boolean;
}) {
  const href = `/${market}/${encodeURIComponent(row.symbol)}?tf=${timeframe}`;
  const flash = usePriceFlash(row.livePrice);
  return (
    <tr data-symbol={row.symbol} className="group border-t border-white/[0.04] transition hover:bg-white/[0.03]">
      <td className="px-2 py-3 pr-3">
        <span className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => toggleFavorite({ market, symbol: row.symbol, base: row.base, name: row.name })}
            title={isFavorite ? "حذف از علاقه‌مندی‌ها" : "افزودن به علاقه‌مندی‌ها"}
            aria-label={isFavorite ? "حذف از علاقه‌مندی‌ها" : "افزودن به علاقه‌مندی‌ها"}
            aria-pressed={isFavorite}
            className={`grid h-7 w-7 place-items-center rounded-lg transition hover:bg-white/5 ${
              isFavorite ? "text-amber-300" : "text-slate-600 hover:text-amber-200"
            }`}
          >
            <StarIcon className="h-4 w-4" filled={isFavorite} />
          </button>
          <span className="num text-xs text-slate-500">{row.rank}</span>
        </span>
      </td>
      <td className="px-4 py-3">
        <Link href={href} className="flex items-center gap-3">
          <CoinAvatar base={row.base} />
          <span>
            <span className="block font-bold text-white">{row.base}</span>
            <span className="block text-[11px] text-slate-500" dir="ltr">
              {row.symbol}
            </span>
          </span>
        </Link>
      </td>
      <td className="px-4 py-3">
        <span className={`num rounded px-1.5 py-0.5 font-semibold text-slate-100 ${flash}`}>
          {formatPrice(row.livePrice, row.tickSize)}
        </span>
        {row.isLive && <span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-emerald-400" title="زنده" />}
      </td>
      <td className={`num px-4 py-3 font-semibold ${row.liveChange >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
        {formatPercent(row.liveChange)}
      </td>
      <td className="num px-4 py-3 text-slate-300">{formatCompact(row.liveQuoteVolume)}</td>
      {TREND_COLUMNS.map((tf) => (
        <td key={tf} className="px-4 py-3">
          <TrendCell item={row.trends[tf]} />
        </td>
      ))}
      <td className="px-4 py-3 text-left">
        <span className="inline-flex items-center gap-1.5">
          <AlertButton coin={{ market, symbol: row.symbol, base: row.base, price: row.livePrice, tickSize: row.tickSize }} />
          <Link
            href={href}
            className="rounded-lg border border-white/10 px-3 py-1.5 text-xs font-semibold text-slate-300 opacity-70 transition group-hover:border-sky-500/40 group-hover:text-white group-hover:opacity-100"
          >
            نمودار ←
          </Link>
        </span>
      </td>
    </tr>
  );
});

/**
 * Watches which rows are on screen (plus a margin above and below) and reports
 * their symbols, at most a few times a second while scrolling.
 */
function useVisibleRows(rows: CoinRow[], onChange?: (symbols: string[]) => void) {
  const tbodyRef = useRef<HTMLTableSectionElement>(null);
  const callback = useRef(onChange);
  useEffect(() => {
    callback.current = onChange;
  });
  const key = rows.map((r) => r.symbol).join(",");

  useEffect(() => {
    const body = tbodyRef.current;
    if (!body || !callback.current) return;
    const visible = new Set<string>();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const report = () => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        // Keep table order so the list is stable between reports.
        const ordered = key.split(",").filter((s) => visible.has(s));
        callback.current?.(ordered);
      }, 250);
    };
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const symbol = (e.target as HTMLElement).dataset.symbol;
          if (!symbol) continue;
          if (e.isIntersecting) visible.add(symbol);
          else visible.delete(symbol);
        }
        report();
      },
      { rootMargin: "600px 0px" },
    );
    body.querySelectorAll<HTMLElement>("tr[data-symbol]").forEach((tr) => observer.observe(tr));
    return () => {
      observer.disconnect();
      if (timer) clearTimeout(timer);
    };
  }, [key]);

  return tbodyRef;
}

function usePriceFlash(price: number) {
  const prev = useRef(price);
  const [cls, setCls] = useState("");
  useEffect(() => {
    if (price === prev.current) return;
    const next = price > prev.current ? "flash-up" : "flash-down";
    prev.current = price;
    setCls("");
    const id = requestAnimationFrame(() => setCls(next));
    return () => cancelAnimationFrame(id);
  }, [price]);
  return cls;
}

function TrendCell({ item }: { item: ScanItem | undefined }) {
  if (!item) return <span className="inline-block h-5 w-16 animate-pulse rounded-full bg-white/5" />;
  if (!item.ok) {
    return (
      <span className="text-xs text-rose-400" title={item.error}>
        داده در دسترس نیست
      </span>
    );
  }
  return (
    <span className="flex items-center gap-2" title={item.reason}>
      <TrendBadge direction={item.direction} />
      {item.direction !== "neutral" && <span className="num text-[11px] text-slate-500">{Math.round(item.strength * 100)}%</span>}
    </span>
  );
}
