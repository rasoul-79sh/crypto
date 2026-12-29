"use client";

import Link from "next/link";
import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useFuturesSignals } from "@/hooks/useFuturesSignals";
import { useLiveTickers } from "@/hooks/useLiveTickers";
import { favoriteKey, toggleFavorite, useFavoriteKeys } from "@/lib/favorites";
import { formatPercent, formatPrice } from "@/lib/format";
import type { FuturesResult, TrendReading } from "@/lib/futures/types";
import { distanceTo, verdictOf, type Verdict } from "@/lib/futures/view";
import type { MarketSummary } from "@/lib/types";
import { AlertButton } from "@/components/alerts/AlertButton";
import { CoinAvatar } from "@/components/ui/CoinLogo";
import { StarIcon } from "@/components/ui/HeaderMenus";
import { TrendBadge } from "@/components/ui/TrendBadge";
import { ActionBadge, Strength } from "./bits";
import { BacktestBox } from "./BacktestBox";
import { WhyList } from "./WhyList";

type Filter = "all" | "long" | "short" | "wait" | "favorites";
const FILTERS: [Filter, string][] = [
  ["all", "همه"],
  ["long", "✓ بخر"],
  ["short", "✓ بفروش"],
  ["wait", "صبر کن"],
  ["favorites", "★ علاقه‌مندی"],
];
const HEADS = ["ارز", "قیمت فعلی", "چه کار کنم؟", "روند روزانه", "روند ۴ ساعته", "روند ۱ ساعته", "ناحیه ورود", "ورود", "حد ضرر", "حد سود", "سود به ضرر", "قدرت سیگنال", ""];
const NO_SYMBOLS: string[] = [];

/** Buy and sell first (strongest on top), then waiting coins by how near their zone is, then the rest. */
function orderOf(v: Verdict | null, price: number): number {
  if (v?.signal) return -1000 - v.signal.strength;
  if (v?.wait) return v.wait.reached ? -500 : distanceTo(v.wait, price);
  return v?.action === "wait" ? 1000 : 2000;
}

/** Futures list: for every coin buy, sell, wait (and where) or stay out. */
export function FuturesBoard({ items, ready }: { items: MarketSummary[]; ready: boolean }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [visible, setVisible] = useState<string[]>(NO_SYMBOLS);
  const symbols = useMemo(() => (ready ? items.map((m) => m.symbol) : NO_SYMBOLS), [items, ready]);
  const { results, backtest, error } = useFuturesSignals(symbols, visible);
  const live = useLiveTickers(useMemo(() => [...visible].sort(), [visible]));
  const favKeys = useFavoriteKeys();

  // Order and filters use the list price (renewed every minute), so rows do not jump while reading.
  const judged = useMemo(
    () =>
      items
        .map((m) => {
          const v = verdictOf(results[m.symbol], m.lastPrice);
          return { m, v, order: orderOf(v, m.lastPrice) };
        })
        .sort((a, b) => a.order - b.order || a.m.rank - b.m.rank),
    [items, results],
  );
  const count = (f: (v: Verdict) => boolean) => judged.filter((x) => x.v && f(x.v)).length;
  const checked = items.filter((m) => results[m.symbol]).length;

  const q = query.trim().toUpperCase();
  const rows = judged.filter(({ m, v }) => {
    if (q && ![m.symbol, m.base, m.name].some((t) => t.toUpperCase().includes(q))) return false;
    if (filter === "favorites") return favKeys.has(favoriteKey("futures", m.symbol));
    if (filter === "wait") return v?.action === "wait";
    if (filter === "long" || filter === "short") return v?.signal?.side === filter;
    return true;
  });
  const listRef = useVisible(rows.map((r) => r.m.symbol).join(","), setVisible);

  return (
    <>
      <BacktestBox backtest={backtest} />
      <section className="glass-tall rounded-2xl">
        <div className="flex flex-col gap-3 border-b border-white/5 p-3 sm:flex-row sm:items-center sm:justify-between sm:p-4">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="جست‌وجوی ارز… (BTC، ETH، …)"
            aria-label="جست‌وجوی ارز"
            className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm text-white outline-none placeholder:text-slate-500 focus:border-sky-500/50 sm:max-w-sm"
          />
          <div className="-mx-3 flex items-center gap-1.5 overflow-x-auto px-3 text-xs whitespace-nowrap [scrollbar-width:none] sm:mx-0 sm:px-0">
            {FILTERS.map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFilter(k)}
                aria-pressed={filter === k}
                className={`shrink-0 rounded-lg px-3 py-2 font-semibold transition sm:py-1.5 ${filter === k ? "bg-white/15 text-white" : "text-slate-400 hover:bg-white/5 hover:text-white"}`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <p className="border-b border-white/5 px-4 py-2.5 text-xs leading-6 text-slate-400">
          <b className="num text-emerald-300">{count((v) => v.signal?.side === "long")}</b> بخر · <b className="num text-rose-300">{count((v) => v.signal?.side === "short")}</b> بفروش ·{" "}
          <b className="num text-amber-300">{count((v) => v.action === "wait")}</b> صبر کن · <b className="num text-slate-200">{count((v) => v.action === "no")}</b> وارد نشو · بررسی‌شده{" "}
          <span className="num text-slate-200">{checked}</span> از <span className="num text-slate-200">{items.length}</span> ارز
          {error && <span className="text-rose-300"> · خطا: {error} (دوباره تلاش می‌شود)</span>}
        </p>
        {rows.length === 0 ? (
          <p className="p-10 text-center text-sm text-slate-500">
            {filter === "all" || filter === "favorites" || q
              ? "ارزی با این مشخصات پیدا نشد."
              : checked < items.length
                ? "هنوز موردی پیدا نشده؛ بررسی ارزها ادامه دارد."
                : "الان هیچ ارزی در این وضعیت نیست. در بخش «صبر کن» ببین کدام‌ها به ناحیه ورود نزدیک‌اند."}
          </p>
        ) : (
          <div className="md:overflow-x-auto">
            <table className="block w-full text-sm md:table md:min-w-[1300px]">
              <thead className="hidden md:table-header-group">
                <tr className="text-right text-xs text-slate-500">
                  {HEADS.map((h) => (
                    <th key={h} className="px-2 py-3 font-medium whitespace-nowrap">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody ref={listRef} className="block md:table-row-group">
                {rows.map(({ m }) => (
                  <Row
                    key={m.symbol}
                    m={m}
                    result={results[m.symbol]}
                    price={live[m.symbol]?.price ?? m.lastPrice}
                    change={live[m.symbol]?.changePercent ?? m.changePercent24h}
                    isFavorite={favKeys.has(favoriteKey("futures", m.symbol))}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

/** A table cell on wide screens, a labelled box on phones. `phone` false = only shown in the table. */
function Cell({ label, children, phone = true, wide }: { label: string; children: ReactNode; phone?: boolean; wide?: boolean }) {
  return (
    <td className={`${phone ? "block" : "hidden"} ${wide ? "col-span-2" : ""} min-w-0 md:table-cell md:px-2 md:py-3`}>
      <span className="mb-0.5 block text-[10px] text-slate-500 md:hidden">{label}</span>
      {children}
    </td>
  );
}

const Row = memo(function Row({ m, result, price, change, isFavorite }: { m: MarketSummary; result: FuturesResult | undefined; price: number; change: number; isFavorite: boolean }) {
  const [open, setOpen] = useState(false);
  const v = verdictOf(result, price);
  const view = result?.ok ? result : null;
  const s = v?.signal ?? null;
  const w = v?.wait ?? null;
  /** Real numbers of a signal, or the likely ones of the zone to wait for (dimmed). */
  const plan = s ?? w;
  const dim = s ? "" : "opacity-60";
  // The entry is decided on 15m, so that is the chart to look at.
  const href = `/futures/${encodeURIComponent(m.symbol)}?tf=15m`;
  const dash = <span className="text-slate-600">—</span>;
  const p = (x: number) => formatPrice(x, m.tickSize);

  return (
    <>
      <tr data-symbol={m.symbol} className={`coin-row grid grid-cols-2 gap-x-3 gap-y-2.5 border-t border-white/[0.06] px-3 py-3 md:table-row ${s ? (s.side === "long" ? "bg-emerald-500/[0.07]" : "bg-rose-500/[0.07]") : ""}`}>
        <td className="block min-w-0 md:table-cell md:px-2 md:py-3">
          <span className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => toggleFavorite({ market: "futures", symbol: m.symbol, base: m.base, name: m.name })}
              aria-label={isFavorite ? "حذف از علاقه‌مندی‌ها" : "افزودن به علاقه‌مندی‌ها"}
              aria-pressed={isFavorite}
              className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg hover:bg-white/5 md:h-7 md:w-7 ${isFavorite ? "text-amber-300" : "text-slate-600 hover:text-amber-200"}`}
            >
              <StarIcon className="h-4 w-4" filled={isFavorite} />
            </button>
            <Link href={href} className="flex min-w-0 items-center gap-2.5">
              <CoinAvatar base={m.base} />
              <span className="truncate font-bold text-white">{m.base}</span>
            </Link>
          </span>
        </td>
        <td className="block text-left md:table-cell md:px-2 md:py-3 md:text-right">
          <span className="num block font-semibold text-slate-100">{p(price)}</span>
          <span className={`num block text-[11px] ${change >= 0 ? "text-emerald-400" : "text-rose-400"}`}>{formatPercent(change)}</span>
        </td>
        <Cell label="چه کار کنم؟">
          {result && !result.ok ? <span className="text-[11px] text-slate-500">{result.error}</span> : !v ? <span className="block h-6 w-20 rounded-lg bg-white/5" /> : <ActionBadge verdict={v} />}
        </Cell>
        <Cell label="روند روزانه" phone={!!view}>{view ? <Trend t={view.trends["1d"]} /> : dash}</Cell>
        <Cell label="روند ۴ ساعته" phone={!!view}>{view ? <Trend t={view.trends["4h"]} /> : dash}</Cell>
        <Cell label="روند ۱ ساعته" phone={!!view?.side}>{view?.side ? <Trend t={view.trends["1h"]} /> : dash}</Cell>
        <Cell label="ناحیه ورود" phone={v?.action === "wait"} wide>
          {w ? (
            <span className="block">
              <span className="num block text-xs whitespace-nowrap text-amber-200" dir="ltr">
                {p(w.zone.low)} – {p(w.zone.high)}
              </span>
              <span className="block text-[11px] whitespace-nowrap text-slate-400">
                {w.side === "long" ? "برای خرید" : "برای فروش"} · {w.reached ? "رسیده، منتظر کندل برگشتی" : <><span className="num">{distanceTo(w, price).toFixed(1)}%</span> فاصله</>}
              </span>
            </span>
          ) : v?.action === "wait" ? (
            <span className="text-[11px] text-slate-500">فعلاً ناحیه مناسبی نیست</span>
          ) : (
            dash
          )}
        </Cell>
        <Cell label={s ? "ورود" : "ورود احتمالی"} phone={!!plan}>{plan ? <span className={`num text-white ${dim}`}>{p(plan.entry)}</span> : dash}</Cell>
        <Cell label={s ? "حد ضرر" : "حد ضرر احتمالی"} phone={!!plan}>{plan ? <span className={`num text-rose-300 ${dim}`}>{p(plan.stop)}</span> : dash}</Cell>
        <Cell label={s ? "حد سود" : "حد سود احتمالی"} phone={!!plan}>{plan ? <span className={`num text-emerald-300 ${dim}`}>{p(plan.target)}</span> : dash}</Cell>
        <Cell label="سود به ضرر" phone={!!plan}>{plan ? <span className={`num text-slate-200 ${dim}`}>1:{plan.rr.toFixed(1)}</span> : dash}</Cell>
        <Cell label="قدرت سیگنال" phone={!!s}>{s ? <Strength value={s.strength} /> : dash}</Cell>
        <td className="col-span-2 flex items-center gap-1.5 md:table-cell md:px-2 md:py-3 md:text-left md:whitespace-nowrap">
          <span className="inline-flex items-center gap-1.5">
            <button
              type="button"
              disabled={!v}
              aria-expanded={open}
              onClick={() => setOpen(!open)}
              className="rounded-lg border border-white/10 px-3 py-1.5 text-xs font-semibold whitespace-nowrap text-slate-300 hover:text-white disabled:opacity-40"
            >
              چرا؟ {open ? "▲" : "▼"}
            </button>
            <AlertButton coin={{ market: "futures", symbol: m.symbol, base: m.base, price, tickSize: m.tickSize }} />
            <Link href={href} className="rounded-lg border border-white/10 px-3 py-1.5 text-xs font-semibold whitespace-nowrap text-slate-300 hover:border-sky-500/40 hover:text-white">
              نمودار ←
            </Link>
          </span>
        </td>
      </tr>
      {open && v && view && (
        <tr className="block border-t border-white/[0.04] bg-black/20 md:table-row">
          <td colSpan={HEADS.length} className="block px-4 py-3 md:table-cell">
            <div className="md:max-w-4xl">
              <WhyList view={view} verdict={v} />
            </div>
          </td>
        </tr>
      )}
    </>
  );
});

function Trend({ t }: { t: TrendReading | null }) {
  return t ? <TrendBadge direction={t.direction} /> : <span className="text-[11px] text-slate-500">داده کم</span>;
}

/** Reports which coins are on screen (with a margin), in table order. */
function useVisible(key: string, onChange: (symbols: string[]) => void) {
  const ref = useRef<HTMLTableSectionElement>(null);
  useEffect(() => {
    const body = ref.current;
    if (!body) return;
    const seen = new Set<string>();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const symbol = (e.target as HTMLElement).dataset.symbol;
          if (!symbol) continue;
          if (e.isIntersecting) seen.add(symbol);
          else seen.delete(symbol);
        }
        timer ??= setTimeout(() => {
          timer = null;
          onChange(key.split(",").filter((s) => seen.has(s)));
        }, 250);
      },
      { rootMargin: "600px 0px" },
    );
    body.querySelectorAll<HTMLElement>("tr[data-symbol]").forEach((tr) => observer.observe(tr));
    return () => {
      observer.disconnect();
      if (timer) clearTimeout(timer);
    };
  }, [key, onChange]);
  return ref;
}
