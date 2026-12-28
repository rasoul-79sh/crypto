"use client";

import Link from "next/link";
import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useFuturesSignals } from "@/hooks/useFuturesSignals";
import { useLiveTickers } from "@/hooks/useLiveTickers";
import { favoriteKey, toggleFavorite, useFavoriteKeys } from "@/lib/favorites";
import { formatPercent, formatPrice, formatTime } from "@/lib/format";
import { useFuturesSettings } from "@/lib/futures/settings";
import type { FuturesResult, PatternId, StrategyId, Zone } from "@/lib/futures/types";
import { placeOf, verdictOf } from "@/lib/futures/view";
import { TIMEFRAME_LABEL, type MarketSummary, type Timeframe } from "@/lib/types";
import { AlertButton } from "@/components/alerts/AlertButton";
import { CoinAvatar } from "@/components/ui/CoinLogo";
import { StarIcon } from "@/components/ui/HeaderMenus";
import { TrendBadge } from "@/components/ui/TrendBadge";
import { SideBadge, Strength } from "./bits";
import { StrategyPicker } from "./StrategyPicker";
import { WhyList } from "./WhyList";

type Filter = "all" | "signals" | "long" | "short" | "favorites";
const FILTERS: [Filter, string][] = [
  ["all", "همه"],
  ["signals", "فقط سیگنال‌ها"],
  ["long", "LONG"],
  ["short", "SHORT"],
  ["favorites", "★ علاقه‌مندی"],
];
const NO_SYMBOLS: string[] = [];

/** Futures list for the chosen strategy. Coins with a signal come first, strongest on top. */
export function FuturesBoard({ items, ready, timeframe }: { items: MarketSummary[]; ready: boolean; timeframe: Timeframe }) {
  const { strategy, patterns } = useFuturesSettings();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [visible, setVisible] = useState<string[]>(NO_SYMBOLS);
  const symbols = useMemo(() => (ready ? items.map((m) => m.symbol) : NO_SYMBOLS), [items, ready]);
  const { results, pool, error } = useFuturesSignals(symbols, visible, strategy, timeframe);
  const live = useLiveTickers(useMemo(() => [...visible].sort(), [visible]));
  const favKeys = useFavoriteKeys();

  // Order and filters use the list price (renewed every minute), so rows do not jump while reading.
  const judged = useMemo(() => {
    const list = items.map((m) => ({ m, v: verdictOf(results[m.symbol], patterns, m.lastPrice) }));
    const rank = (x: (typeof list)[number]) => x.v?.signal?.strength ?? -1;
    return list.sort((a, b) => rank(b) - rank(a) || a.m.rank - b.m.rank);
  }, [items, results, patterns]);
  const longs = judged.filter((x) => x.v?.signal?.side === "long").length;
  const shorts = judged.filter((x) => x.v?.signal?.side === "short").length;
  const checked = items.filter((m) => results[m.symbol]).length;

  const q = query.trim().toUpperCase();
  const rows = judged.filter(({ m, v }) => {
    if (q && ![m.symbol, m.base, m.name].some((t) => t.toUpperCase().includes(q))) return false;
    if (filter === "favorites") return favKeys.has(favoriteKey("futures", m.symbol));
    if (filter === "signals") return !!v?.signal;
    if (filter === "long" || filter === "short") return v?.signal?.side === filter;
    return true;
  });
  const listRef = useVisible(rows.map((r) => r.m.symbol).join(","), setVisible);
  const heads = strategy === "mtf" ? MTF_HEADS : PATTERN_HEADS;

  return (
    <>
      <StrategyPicker pool={pool} />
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
          <b className="num text-emerald-300">{longs}</b> سیگنال LONG و <b className="num text-rose-300">{shorts}</b> سیگنال SHORT · بررسی‌شده <span className="num text-slate-200">{checked}</span> از{" "}
          <span className="num text-slate-200">{items.length}</span> ارز
          {strategy === "patterns" ? ` در تایم‌فریم ${TIMEFRAME_LABEL[timeframe]}` : " (روند: روزانه و ۴ ساعته، ورود: ۱ ساعته و ۱۵ دقیقه)"}
          {error && <span className="text-rose-300"> · خطا: {error} (دوباره تلاش می‌شود)</span>}
        </p>
        {rows.length === 0 ? (
          <p className="p-10 text-center text-sm text-slate-500">
            {filter === "all" || filter === "favorites" || q ? "ارزی با این مشخصات پیدا نشد." : checked < items.length ? "هنوز سیگنالی پیدا نشده؛ بررسی ارزها ادامه دارد." : "الان هیچ ارزی شرایط این استراتژی را ندارد. معامله نکردن هم یک تصمیم است."}
          </p>
        ) : (
          <div className="md:overflow-x-auto">
            <table className={`block w-full text-sm md:table ${strategy === "mtf" ? "md:min-w-[1560px]" : "md:min-w-[1160px]"}`}>
              <thead className="hidden md:table-header-group">
                <tr className="text-right text-xs text-slate-500">
                  {["ارز", "قیمت فعلی", ...heads, ""].map((h, i) => (
                    <th key={i} className="px-3 py-3 font-medium whitespace-nowrap">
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
                    strategy={strategy}
                    result={results[m.symbol]}
                    enabled={patterns}
                    price={live[m.symbol]?.price ?? m.lastPrice}
                    change={live[m.symbol]?.changePercent ?? m.changePercent24h}
                    timeframe={timeframe}
                    isFavorite={favKeys.has(favoriteKey("futures", m.symbol))}
                    columns={heads.length + 3}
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

const PLAN_HEADS = ["ورود", "حد ضرر", "حد سود", "سود به ضرر", "قدرت سیگنال"];
const PATTERN_HEADS = ["سیگنال", "دلیل", ...PLAN_HEADS, "زمان سیگنال"];
const MTF_HEADS = ["سیگنال", "روند روزانه", "روند ۴ ساعته", "هم‌جهتی", "نزدیک‌ترین حمایت", "نزدیک‌ترین مقاومت", "وضعیت قیمت", "تایم سیگنال", ...PLAN_HEADS];

/** A table cell on wide screens, a labelled box on phones. `phone` false = only shown in the table. */
function Cell({ label, children, phone = true, wide }: { label: string; children: ReactNode; phone?: boolean; wide?: boolean }) {
  return (
    <td className={`${phone ? "block" : "hidden"} ${wide ? "col-span-2" : ""} min-w-0 md:table-cell md:px-3 md:py-3`}>
      <span className="mb-0.5 block text-[10px] text-slate-500 md:hidden">{label}</span>
      {children}
    </td>
  );
}

const Row = memo(function Row({
  m,
  strategy,
  result,
  enabled,
  price,
  change,
  timeframe,
  isFavorite,
  columns,
}: {
  m: MarketSummary;
  strategy: StrategyId;
  result: FuturesResult | undefined;
  enabled: PatternId[];
  price: number;
  change: number;
  timeframe: Timeframe;
  isFavorite: boolean;
  columns: number;
}) {
  const [open, setOpen] = useState(false);
  const v = verdictOf(result, enabled, price);
  const s = v?.signal ?? null;
  const view = result?.ok && result.strategy === "mtf" ? result.view : null;
  const tf = strategy === "mtf" ? (s?.timeframe ?? "1h") : timeframe;
  const href = `/futures/${encodeURIComponent(m.symbol)}?tf=${tf}`;
  const dash = <span className="text-slate-600">—</span>;
  const p = (x: number) => formatPrice(x, m.tickSize);

  const signalCell = (
    <Cell label="سیگنال">
      {result && !result.ok ? <span className="text-[11px] text-slate-500">{result.error}</span> : !v ? <span className="block h-6 w-20 rounded-lg bg-white/5" /> : <SideBadge side={s?.side ?? null} />}
    </Cell>
  );
  const plan = (
    <>
      <Cell label="ورود" phone={!!s}>{s ? <span className="num text-white">{p(s.entry)}</span> : dash}</Cell>
      <Cell label="حد ضرر" phone={!!s}>{s ? <span className="num text-rose-300">{p(s.stop)}</span> : dash}</Cell>
      <Cell label="حد سود" phone={!!s}>{s ? <span className="num text-emerald-300">{p(s.target)}</span> : dash}</Cell>
      <Cell label="سود به ضرر" phone={!!s}>{s ? <span className="num text-slate-200">1:{s.rr.toFixed(1)}</span> : dash}</Cell>
      <Cell label="قدرت سیگنال" phone={!!s}>{s ? <Strength value={s.strength} /> : dash}</Cell>
    </>
  );

  return (
    <>
      <tr data-symbol={m.symbol} className={`coin-row grid grid-cols-2 gap-x-3 gap-y-2.5 border-t border-white/[0.06] px-3 py-3 md:table-row ${s ? "bg-white/[0.03]" : ""}`}>
        <td className="block min-w-0 md:table-cell md:px-3 md:py-3">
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
        <td className="block text-left md:table-cell md:px-3 md:py-3 md:text-right">
          <span className="num block font-semibold text-slate-100">{p(price)}</span>
          <span className={`num block text-[11px] ${change >= 0 ? "text-emerald-400" : "text-rose-400"}`}>{formatPercent(change)}</span>
        </td>
        {signalCell}
        {strategy === "mtf" ? (
          <>
            <Cell label="روند روزانه">{view ? view.daily ? <TrendBadge direction={view.daily} /> : <span className="text-[11px] text-slate-500">داده کم</span> : dash}</Cell>
            <Cell label="روند ۴ ساعته">{view ? view.h4 ? <TrendBadge direction={view.h4} /> : <span className="text-[11px] text-slate-500">داده کم</span> : dash}</Cell>
            <Cell label="هم‌جهتی">{view ? <span className={`text-xs whitespace-nowrap ${view.aligned ? "text-emerald-300" : "text-slate-500"}`}>{view.aligned ? "✓ هم‌جهت" : "✕ ناهم‌جهت"}</span> : dash}</Cell>
            <Cell label="نزدیک‌ترین حمایت">{view ? <ZoneText z={view.supports[0]} tick={m.tickSize} cls="text-emerald-300" /> : dash}</Cell>
            <Cell label="نزدیک‌ترین مقاومت">{view ? <ZoneText z={view.resistances[0]} tick={m.tickSize} cls="text-rose-300" /> : dash}</Cell>
            <Cell label="وضعیت قیمت">{view ? <span className="text-xs whitespace-nowrap text-slate-300">{placeOf(view, price)}</span> : dash}</Cell>
            <Cell label="تایم سیگنال" phone={!!s}>{s ? <span className="text-xs whitespace-nowrap text-slate-300">{TIMEFRAME_LABEL[s.timeframe]}</span> : dash}</Cell>
            {plan}
          </>
        ) : (
          <>
            <Cell label="دلیل">{s ? <span className="text-xs leading-6 font-semibold text-slate-200">{s.title}</span> : v ? <span className="text-[11px] text-slate-500">{v.planned ? "از ورود گذشته" : "الگویی نیست"}</span> : dash}</Cell>
            {plan}
            <Cell label="زمان سیگنال" phone={!!s}>{s ? <span className="text-xs whitespace-nowrap text-slate-400">{formatTime(s.time)}</span> : dash}</Cell>
          </>
        )}
        <td className="col-span-2 flex items-center gap-1.5 md:table-cell md:px-3 md:py-3 md:text-left md:whitespace-nowrap">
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
      {open && v && result?.ok && (
        <tr className="block border-t border-white/[0.04] bg-black/20 md:table-row">
          <td colSpan={columns} className="block px-4 py-3 md:table-cell">
            <div className="md:max-w-4xl">
              <WhyList result={result} verdict={v} enabled={enabled} />
            </div>
          </td>
        </tr>
      )}
    </>
  );
});

function ZoneText({ z, tick, cls }: { z: Zone | undefined; tick: number; cls: string }) {
  if (!z) return <span className="text-slate-600">—</span>;
  return (
    <span title={`ناحیه ${TIMEFRAME_LABEL[z.timeframe]}، از ${formatPrice(z.low, tick)} تا ${formatPrice(z.high, tick)}`}>
      <span className={`num block text-xs ${cls}`}>{formatPrice((z.low + z.high) / 2, tick)}</span>
      <span className="block text-[10px] whitespace-nowrap text-slate-500">
        {TIMEFRAME_LABEL[z.timeframe]} · امتیاز <span className="num">{z.score}</span>
      </span>
    </span>
  );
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
