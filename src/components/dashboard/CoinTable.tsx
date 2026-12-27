"use client";

import Link from "next/link";
import { memo, useEffect, useRef, useState } from "react";
import { FRESH_CANDLES, PATTERN_LABEL, type ReversalPattern } from "@/lib/analysis/reversals";
import { formatCompact, formatPercent, formatPrice } from "@/lib/format";
import type { ScanItem } from "@/lib/scan-types";
import { nextRsiSort, TABLE_RSI_PERIOD, type RsiReading, type RsiSort } from "@/lib/rsi";
import { TIMEFRAME_LABEL, type MarketSummary, type MarketType, type Timeframe } from "@/lib/types";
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
  rsi,
  rsiSort = null,
  onRsiSort,
  onVisibleSymbolsChange,
}: {
  rows: CoinRow[];
  market: MarketType;
  timeframe: Timeframe;
  /** RSI per symbol on `timeframe`; missing = still being computed. */
  rsi: Record<string, RsiReading | undefined>;
  rsiSort?: RsiSort;
  /** Makes the RSI header clickable. */
  onRsiSort?: (next: RsiSort) => void;
  /** Called with the symbols of the rows currently on screen (used to stream live prices only for those). */
  onVisibleSymbolsChange?: (symbols: string[]) => void;
}) {
  const favKeys = useFavoriteKeys();
  const tbodyRef = useVisibleRows(rows, onVisibleSymbolsChange);
  if (rows.length === 0) {
    return <p className="p-10 text-center text-sm text-slate-500">ارزی با این مشخصات پیدا نشد.</p>;
  }
  return (
    <div className="md:overflow-x-auto">
      {/* Below `md` the same rows are laid out as cards (see Row). */}
      <table className="block w-full text-sm md:table md:min-w-[1080px]">
        <thead className="hidden md:table-header-group">
          <tr className="text-right text-xs text-slate-500">
            <th className="px-4 py-3 font-medium">#</th>
            <th className="px-4 py-3 font-medium">ارز</th>
            <th className="px-4 py-3 font-medium">قیمت لحظه‌ای</th>
            <th className="px-4 py-3 font-medium">تغییر ۲۴h</th>
            <th className="px-4 py-3 font-medium">حجم ۲۴h (USDT)</th>
            <th className="px-4 py-3 font-medium" aria-sort={rsiSort === "asc" ? "ascending" : rsiSort === "desc" ? "descending" : "none"}>
              {onRsiSort ? (
                <button type="button" onClick={() => onRsiSort(nextRsiSort(rsiSort))} className={`hover:text-white ${rsiSort ? "text-sky-300" : ""}`}>
                  <RsiTitle timeframe={timeframe} /> {rsiSort === "asc" ? "▲" : rsiSort === "desc" ? "▼" : "↕"}
                </button>
              ) : (
                <RsiTitle timeframe={timeframe} />
              )}
            </th>
            {TREND_COLUMNS.map((tf) => (
              <th key={tf} className="px-4 py-3 font-medium">
                {TREND_COLUMN_LABEL[tf]}
              </th>
            ))}
            <th className="px-4 py-3" />
          </tr>
        </thead>
        <tbody ref={tbodyRef} className="block md:table-row-group">
          {rows.map((r) => (
            <Row
              key={r.symbol}
              row={r}
              market={market}
              timeframe={timeframe}
              rsiValue={rsi[r.symbol] ? (rsi[r.symbol]!.value?.toFixed(1) ?? null) : undefined}
              rsiUpdating={rsi[r.symbol]?.updating ?? false}
              rsiNote={rsi[r.symbol]?.note ?? null}
              reversal={r.scan?.ok ? (r.scan.reversal?.pattern ?? null) : null}
              isFavorite={favKeys.has(favoriteKey(market, r.symbol))}
            />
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
  rsiValue,
  rsiUpdating,
  rsiNote,
  reversal,
  isFavorite,
}: {
  row: CoinRow;
  market: MarketType;
  timeframe: Timeframe;
  /** Formatted RSI; null = not available, undefined = loading. Plain values keep the row memoised. */
  rsiValue: string | null | undefined;
  rsiUpdating: boolean;
  rsiNote: string | null;
  /** Bullish reversal candle in the last few closed candles of `timeframe`. */
  reversal: ReversalPattern | null;
  isFavorite: boolean;
}) {
  const href = `/${market}/${encodeURIComponent(row.symbol)}?tf=${timeframe}`;
  const flash = usePriceFlash(row.livePrice);
  return (
    <tr data-symbol={row.symbol} className="coin-row group grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 border-t border-white/[0.06] px-3 py-3 transition hover:bg-white/[0.03] md:table-row">
      <td className="col-start-1 row-start-1 md:px-2 md:py-3 md:pr-3">
        <span className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => toggleFavorite({ market, symbol: row.symbol, base: row.base, name: row.name })}
            title={isFavorite ? "حذف از علاقه‌مندی‌ها" : "افزودن به علاقه‌مندی‌ها"}
            aria-label={isFavorite ? "حذف از علاقه‌مندی‌ها" : "افزودن به علاقه‌مندی‌ها"}
            aria-pressed={isFavorite}
            className={`grid h-9 w-9 place-items-center rounded-lg transition hover:bg-white/5 md:h-7 md:w-7 ${
              isFavorite ? "text-amber-300" : "text-slate-600 hover:text-amber-200"
            }`}
          >
            <StarIcon className="h-4 w-4" filled={isFavorite} />
          </button>
          <span className="num hidden text-xs text-slate-500 md:inline">{row.rank}</span>
        </span>
      </td>
      <td className="col-start-2 row-start-1 min-w-0 md:px-4 md:py-3">
        <Link href={href} className="flex min-w-0 items-center gap-2.5 md:gap-3">
          <CoinAvatar base={row.base} />
          <span className="min-w-0">
            <span className="block truncate font-bold text-white">{row.base}</span>
            <span className="block truncate text-right text-[11px] text-slate-500" dir="ltr">
              {row.symbol}
            </span>
            {reversal && (
              <span
                className="mt-1 inline-block rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-bold whitespace-nowrap text-sky-300"
                title={`در ${FRESH_CANDLES} کندل بسته‌شده آخر تایم‌فریم ${TIMEFRAME_LABEL[timeframe]}`}
              >
                ▲ {PATTERN_LABEL[reversal].up}
              </span>
            )}
          </span>
        </Link>
      </td>
      <td className="col-start-3 row-start-1 text-left md:px-4 md:py-3 md:text-right">
        <span className={`num rounded px-1.5 py-0.5 text-base font-semibold text-slate-100 md:text-sm ${flash}`}>
          {formatPrice(row.livePrice, row.tickSize)}
        </span>
        {row.isLive && <span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-emerald-400" title="زنده" />}
        <span className={`num mt-0.5 block px-1.5 text-xs font-semibold md:hidden ${row.liveChange >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
          {formatPercent(row.liveChange)}
        </span>
      </td>
      <td className={`num hidden px-4 py-3 font-semibold md:table-cell ${row.liveChange >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
        {formatPercent(row.liveChange)}
      </td>
      <td className="num hidden px-4 py-3 text-slate-300 md:table-cell">{formatCompact(row.liveQuoteVolume)}</td>
      <td className="col-span-2 col-start-1 row-start-2 mt-2 flex items-center gap-3 text-[11px] text-slate-500 md:table-cell md:px-4 md:py-3 md:text-sm">
        <span className="flex items-center gap-1.5 md:hidden">RSI</span>
        <RsiCell value={rsiValue} updating={rsiUpdating} note={rsiNote} />
        <span className="md:hidden">
          حجم <span className="num text-slate-300">{formatCompact(row.liveQuoteVolume)}</span>
        </span>
      </td>
      {/* Phones: the three trends share one line. */}
      <td className="col-span-3 col-start-1 row-start-3 mt-2.5 grid grid-cols-3 gap-1.5 md:hidden">
        {TREND_COLUMNS.map((tf) => (
          <span key={tf} className="flex min-w-0 flex-col items-center gap-1 rounded-lg bg-white/[0.03] px-1 py-1.5">
            <span className="text-[10px] text-slate-500">{TREND_COLUMN_LABEL[tf]}</span>
            <TrendCell item={row.trends[tf]} />
          </span>
        ))}
      </td>
      {TREND_COLUMNS.map((tf) => (
        <td key={tf} className="hidden px-4 py-3 md:table-cell">
          <TrendCell item={row.trends[tf]} />
        </td>
      ))}
      <td className="col-start-3 row-start-2 mt-2 text-left md:px-4 md:py-3">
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

function RsiTitle({ timeframe }: { timeframe: Timeframe }) {
  return (
    <span title={`RSI دوره ${TABLE_RSI_PERIOD} روی تایم‌فریم ${TIMEFRAME_LABEL[timeframe]}، همراه با قیمت لحظه‌ای`}>
      RSI <span className="text-[10px] text-slate-500">({TIMEFRAME_LABEL[timeframe]})</span>
    </span>
  );
}

function RsiCell({ value, updating, note }: { value: string | null | undefined; updating: boolean; note: string | null }) {
  if (value === undefined) return <span className="inline-block h-5 w-10 rounded bg-white/5" />;
  if (value === null) {
    return (
      <span className="text-slate-600" title={note ?? undefined}>
        —
      </span>
    );
  }
  const n = Number(value);
  const cls = n >= 70 ? "bg-rose-500/12 text-rose-300" : n <= 30 ? "bg-emerald-500/12 text-emerald-300" : "text-slate-200";
  const title = updating ? "کندل جدید بسته شده و محاسبه آن در راه است" : n >= 70 ? "اشباع خرید (۷۰ به بالا)" : n <= 30 ? "اشباع فروش (۳۰ به پایین)" : undefined;
  return (
    <span className={`num rounded px-1.5 py-0.5 font-semibold ${cls} ${updating ? "opacity-50" : ""}`} title={title}>
      {value}
    </span>
  );
}

function TrendCell({ item }: { item: ScanItem | undefined }) {
  if (!item) return <span className="inline-block h-5 w-16 rounded-full bg-white/5" />;
  if (!item.ok) {
    return (
      <span className="text-xs text-rose-400" title={item.error}>
        داده در دسترس نیست
      </span>
    );
  }
  return (
    <span className="flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 md:flex-nowrap md:justify-start" title={item.reason}>
      <TrendBadge direction={item.direction} />
      {item.direction !== "neutral" && <span className="num text-[11px] text-slate-500">{Math.round(item.strength * 100)}%</span>}
    </span>
  );
}
