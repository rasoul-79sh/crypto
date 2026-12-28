"use client";

import { useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useLiveTickers } from "@/hooks/useLiveTickers";
import { useMarkets } from "@/hooks/useMarkets";
import { useRsiReadings } from "@/hooks/useRsiReadings";
import { useScan } from "@/hooks/useScan";
import { useSignals } from "@/hooks/useSignals";
import type { TrendDirection } from "@/lib/analysis/types";
import { nextRsiSort, sortByRsi, type RsiSort } from "@/lib/rsi";
import { liveVerdict } from "@/lib/signal/positions";
import { TIMEFRAME_LABEL, type MarketsResponse, type MarketType, type Timeframe } from "@/lib/types";
import { ErrorState } from "@/components/ui/ErrorState";
import { TimeframeSelector } from "@/components/ui/TimeframeSelector";
import { useFavoriteKeys, favoriteKey } from "@/lib/favorites";
import { CoinTable, type CoinRow } from "./CoinTable";
import { FuturesBoard } from "@/components/futures/FuturesBoard";
import { updateFutures, useFuturesSettings } from "@/lib/futures/settings";
import { StatCard } from "./StatCard";

type Filter = "all" | "buy" | "favorites" | "reversal" | TrendDirection;

const NO_SYMBOLS: string[] = [];

const MARKET_TITLE: Record<MarketType, string> = {
  spot: "بازار اسپات",
  futures: "بازار فیوچرز (USDT-M)",
};

export function Dashboard({
  market,
  initialTimeframe,
  initial = null,
}: {
  market: MarketType;
  initialTimeframe: Timeframe;
  /** First coins, rendered by the server. */
  initial?: MarketsResponse | null;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [timeframe, setTimeframe] = useState<Timeframe>(initialTimeframe);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [rsiSort, setRsiSort] = useState<RsiSort>(null);
  const [visibleSymbols, setVisibleSymbols] = useState<string[]>(NO_SYMBOLS);

  const { data, partial, error, loading } = useMarkets(market, initial);
  const symbols = useMemo(() => (partial ? NO_SYMBOLS : (data?.items.map((m) => m.symbol) ?? NO_SYMBOLS)), [data, partial]);
  // Futures: the signal board of the chosen strategy, or the market table. Spot always has the table.
  const futures = useFuturesSettings();
  const board = market === "futures" && futures.view === "signals";
  /** The table's scans rest while the board is shown, so its signals arrive sooner. */
  const scanned = board ? NO_SYMBOLS : symbols;
  // Fixed trend columns (1h / 4h / daily). The selected timeframe drives filters and stats;
  // 15m has no column, so it is only scanned while it is the selected one.
  const scan1h = useScan(market, "1h", scanned, timeframe === "1h");
  const scan4h = useScan(market, "4h", scanned, timeframe === "4h");
  const scan1d = useScan(market, "1d", scanned, timeframe === "1d");
  const scan15m = useScan(market, "15m", timeframe === "15m" ? scanned : NO_SYMBOLS, true);
  const scan = { "15m": scan15m, "1h": scan1h, "4h": scan4h, "1d": scan1d }[timeframe];
  const favKeys = useFavoriteKeys();
  // Buy signals exist for spot only.
  const isSpot = market === "spot";
  const signals = useSignals(isSpot ? symbols : NO_SYMBOLS, visibleSymbols, timeframe);
  const signalCount = Object.keys(signals).length;

  const changeTf = (tf: Timeframe) => {
    setTimeframe(tf);
    router.replace(`${pathname}?tf=${tf}`, { scroll: false });
  };

  // Live prices are merged only into the rows on screen (see below).
  const rows: CoinRow[] = useMemo(
    () =>
      (data?.items ?? []).map((m) => ({
        ...m,
        livePrice: m.lastPrice,
        liveChange: m.changePercent24h,
        liveQuoteVolume: m.quoteVolume24h,
        isLive: false,
        scan: scan.results[m.symbol],
        trends: {
          "1h": scan1h.results[m.symbol],
          "4h": scan4h.results[m.symbol],
          "1d": scan1d.results[m.symbol],
        },
      })),
    [data, scan.results, scan1h.results, scan4h.results, scan1d.results],
  );

  const stats = useMemo(() => {
    let up = 0, down = 0, neutral = 0, failed = 0;
    for (const r of rows) {
      if (!r.scan) continue;
      if (!r.scan.ok) failed++;
      else if (r.scan.direction === "up") up++;
      else if (r.scan.direction === "down") down++;
      else neutral++;
    }
    return { up, down, neutral, failed, analysed: up + down + neutral };
  }, [rows]);

  const filtered = useMemo(() => {
    const q = query.trim().toUpperCase();
    return rows.filter((r) => {
      if (q && !r.symbol.toUpperCase().includes(q) && !r.base.toUpperCase().includes(q) && !r.name.toUpperCase().includes(q)) {
        return false;
      }
      if (filter === "favorites") return favKeys.has(favoriteKey(market, r.symbol));
      if (filter === "buy") {
        const s = signals[r.symbol];
        return !!s?.ok && liveVerdict(s.verdict, s.plan, r.lastPrice) === "buy";
      }
      if (filter === "reversal") return !!(r.scan?.ok && r.scan.reversal);
      if (filter !== "all") return r.scan?.ok && r.scan.direction === filter;
      return true;
    });
  }, [rows, query, filter, favKeys, market, signals]);

  // All coins are on one page. Live prices are streamed only for the rows on screen
  // (plus a margin), so scrolling through 500 coins stays smooth.
  // Sorted by name, so a new row order alone does not resubscribe the stream.
  const streamSymbols = useMemo(() => (board ? NO_SYMBOLS : [...visibleSymbols].sort()), [visibleSymbols, board]);
  const live = useLiveTickers(streamSymbols);
  const rsi = useRsiReadings(data?.items, data?.updatedAt ?? 0, scan.results, timeframe, live);
  // While sorted, the column shows exactly the values the order is based on (refreshed every 10 s).
  const shownRsi = rsiSort ? rsi.snapshot : rsi.live;
  const sorted = useMemo(() => sortByRsi(filtered, rsi.snapshot, rsiSort), [filtered, rsi.snapshot, rsiSort]);
  const rsiCount = useMemo(() => Object.values(rsi.snapshot).filter((r) => r?.value != null).length, [rsi.snapshot]);
  const tableRows: CoinRow[] = useMemo(
    () =>
      sorted.map((r) => {
        const t = live[r.symbol];
        if (!t) return r;
        return {
          ...r,
          livePrice: t.price,
          liveChange: t.changePercent,
          liveQuoteVolume: Number.isFinite(t.quoteVolume) ? t.quoteVolume : r.liveQuoteVolume,
          isLive: true,
        };
      }),
    [sorted, live],
  );

  const scanning = scan.progress.total > 0 && scan.progress.done < scan.progress.total;

  return (
    <div className="space-y-4 sm:space-y-6">
      <section className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-semibold tracking-widest text-sky-400">{market.toUpperCase()} · TOOBIT</p>
          <h1 className="mt-1 text-xl font-extrabold text-white sm:text-3xl">{MARKET_TITLE[market]}</h1>
          <p className="mt-1 text-xs leading-6 text-slate-400 sm:text-sm">
            ۵۰۰ ارز برتر قابل معامله براساس حجم ۲۴ ساعته · تحلیل روی کندل‌های بسته‌شده{board && futures.strategy === "mtf" ? "" : ` تایم‌فریم ${TIMEFRAME_LABEL[timeframe]}`}
          </p>
        </div>
        {!(board && futures.strategy === "mtf") && <TimeframeSelector value={timeframe} onChange={changeTf} />}
      </section>

      {market === "futures" && (
        <div className="flex w-full rounded-xl border border-white/10 bg-white/[0.03] p-1 sm:inline-flex sm:w-auto">
          {(
            [
              ["signals", "سیگنال‌ها"],
              ["market", "جدول بازار"],
            ] as const
          ).map(([view, label]) => (
            <button
              key={view}
              type="button"
              aria-pressed={futures.view === view}
              onClick={() => updateFutures({ view })}
              className={`flex-1 rounded-lg px-4 py-2 text-sm font-semibold transition sm:flex-none sm:py-1.5 ${futures.view === view ? "bg-white/15 text-white shadow" : "text-slate-400 hover:text-white"}`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {board && data ? (
        <FuturesBoard items={data.items} ready={!partial} timeframe={timeframe} />
      ) : (
        <>
          <section className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
            <StatCard
              label="ارزهای بررسی‌شده"
              value={stats.analysed}
              total={partial ? undefined : data?.items.length}
              accent="sky"
              hint={scanning ? `در حال تحلیل… ${scan.progress.done}/${scan.progress.total}` : stats.failed ? `${stats.failed} مورد ناموفق` : "تحلیل کامل"}
              progress={scan.progress.total ? scan.progress.done / scan.progress.total : 0}
            />
            <StatCard label="روند صعودی" value={stats.up} total={stats.analysed} accent="emerald" />
            <StatCard label="روند نزولی" value={stats.down} total={stats.analysed} accent="rose" />
            <StatCard label="خنثی" value={stats.neutral} total={stats.analysed} accent="amber" />
          </section>

          {scan.error && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">
              خطا در تحلیل: {scan.error}
            </div>
          )}

          <section className="glass-tall rounded-2xl">
            <div className="flex flex-col gap-3 border-b border-white/5 p-3 sm:p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative w-full sm:max-w-sm">
                <svg viewBox="0 0 24 24" className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="11" cy="11" r="7" />
                  <path d="M20 20l-3.5-3.5" strokeLinecap="round" />
                </svg>
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="جست‌وجوی ارز… (BTC، ETH، …)"
                  className="w-full rounded-xl border border-white/10 bg-black/30 py-2.5 pl-3 pr-9 text-sm text-white outline-none placeholder:text-slate-500 focus:border-sky-500/50"
                />
              </div>
              <div className="-mx-3 flex items-center gap-1.5 overflow-x-auto px-3 text-xs whitespace-nowrap [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
                {(
                  [
                    ["all", "همه"],
                    ...(isSpot ? ([["buy", "✓ سیگنال خرید"]] as const) : []),
                    ["reversal", "کندل بازگشتی ▲"],
                    ["favorites", "★ علاقه‌مندی"],
                    ["up", "صعودی"],
                    ["down", "نزولی"],
                    ["neutral", "خنثی"],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    onClick={() => setFilter(k)}
                    className={`shrink-0 rounded-lg px-3 py-2 font-semibold transition sm:py-1.5 ${
                      filter === k ? "bg-white/15 text-white" : "text-slate-400 hover:bg-white/5 hover:text-white"
                    }`}
                  >
                    {label}
                  </button>
                ))}
                <span className="mx-1 h-5 w-px shrink-0 bg-white/10" />
                <button
                  type="button"
                  onClick={() => setRsiSort(nextRsiSort(rsiSort))}
                  aria-pressed={rsiSort !== null}
                  title={`مرتب‌سازی همه ارزها بر اساس RSI تایم‌فریم ${TIMEFRAME_LABEL[timeframe]} (کلیک: کم به زیاد، زیاد به کم، خاموش)`}
                  className={`shrink-0 rounded-lg px-3 py-2 font-semibold transition sm:py-1.5 ${
                    rsiSort ? "bg-sky-500/20 text-sky-200" : "text-slate-400 hover:bg-white/5 hover:text-white"
                  }`}
                >
                  {rsiSort === "asc" ? "RSI: کم به زیاد ▲" : rsiSort === "desc" ? "RSI: زیاد به کم ▼" : "مرتب‌سازی RSI ↕"}
                </button>
              </div>
            </div>

            {filter === "buy" && (
              <p className="border-b border-white/5 px-4 py-2.5 text-[11px] leading-5 text-slate-400">
                ارزهایی که الان در تایم‌فریم {TIMEFRAME_LABEL[timeframe]} سیگنال خرید دارند. تا این لحظه <span className="num text-slate-200">{Math.min(signalCount, symbols.length)}</span> ارز از{" "}
                <span className="num text-slate-200">{symbols.length}</span> بررسی شده{signalCount < symbols.length ? "؛ بقیه کم‌کم اضافه می‌شوند." : "."}
              </p>
            )}
            {filter === "reversal" && (
              <p className="border-b border-white/5 px-4 py-2.5 text-[11px] leading-5 text-slate-400">
                ارزهایی که در ۳ کندل بسته‌شده آخر تایم‌فریم {TIMEFRAME_LABEL[timeframe]} کندل بازگشتی صعودی داده‌اند.
              </p>
            )}
            {error && partial && (
              <p className="border-b border-white/5 bg-rose-500/10 px-4 py-2.5 text-xs leading-5 text-rose-300">فهرست کامل دریافت نشد، دوباره تلاش می‌شود: {error}</p>
            )}
            {error && !data ? (
              <div className="p-6">
                <ErrorState title="دریافت فهرست بازار ناموفق بود" message={error} onRetry={() => location.reload()} />
              </div>
            ) : loading && !data ? (
              <TableSkeleton />
            ) : (
              <>
                <CoinTable
                  rows={tableRows}
                  market={market}
                  timeframe={timeframe}
                  rsi={shownRsi}
                  rsiSort={rsiSort}
                  onRsiSort={setRsiSort}
                  onVisibleSymbolsChange={setVisibleSymbols}
                  signals={isSpot ? signals : undefined}
                />
                {tableRows.length > 0 && !partial && (
                  <p className="border-t border-white/5 p-4 text-center text-xs text-slate-500">
                    نمایش همه <span className="num text-slate-300">{tableRows.length}</span> ارز
                    {rsiSort && (
                      <>
                        {" "}
                        · RSI برای <span className="num text-slate-300">{rsiCount}</span> ارز از {data?.items.length} آماده است؛ بقیه در انتهای جدول‌اند
                      </>
                    )}
                  </p>
                )}
              </>
            )}
          </section>
        </>
      )}

      {data && (
        <p className="text-center text-xs text-slate-500">
          {data.totalTradable} بازار فعال USDT در Toobit یافت شد · نمایش {partial ? "۵۰۰" : data.items.length} مورد برتر · بدون ثبت هیچ سفارشی
        </p>
      )}
    </div>
  );
}

function TableSkeleton() {
  return (
    <div className="space-y-2 p-4">
      {Array.from({ length: 10 }).map((_, i) => (
        <div key={i} className="h-12 animate-pulse rounded-lg bg-white/[0.04]" />
      ))}
    </div>
  );
}
