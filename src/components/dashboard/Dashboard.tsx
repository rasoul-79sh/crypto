"use client";

import { useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useLiveTickers } from "@/hooks/useLiveTickers";
import { useMarkets } from "@/hooks/useMarkets";
import { useScan } from "@/hooks/useScan";
import type { TrendDirection } from "@/lib/analysis/types";
import { TIMEFRAME_LABEL, type MarketType, type Timeframe } from "@/lib/types";
import { ErrorState } from "@/components/ui/ErrorState";
import { TimeframeSelector } from "@/components/ui/TimeframeSelector";
import { useFavoriteKeys, favoriteKey } from "@/lib/favorites";
import { CoinTable, type CoinRow } from "./CoinTable";
import { StatCard } from "./StatCard";

type Filter = "all" | "favorites" | TrendDirection;

const NO_SYMBOLS: string[] = [];
/** Rows rendered per page: 500 live rows at once would make the table sluggish. */
const PAGE_SIZE = 100;

const MARKET_TITLE: Record<MarketType, string> = {
  spot: "بازار اسپات",
  futures: "بازار فیوچرز (USDT-M)",
};

export function Dashboard({ market, initialTimeframe }: { market: MarketType; initialTimeframe: Timeframe }) {
  const router = useRouter();
  const pathname = usePathname();
  const [timeframe, setTimeframe] = useState<Timeframe>(initialTimeframe);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [page, setPage] = useState(0);

  const { data, error, loading } = useMarkets(market);
  const symbols = useMemo(() => data?.items.map((m) => m.symbol) ?? [], [data]);
  // Fixed trend columns (15m / 1h / 4h) plus the selected timeframe for filters and stats.
  const scan15m = useScan(market, "15m", symbols);
  const scan1h = useScan(market, "1h", symbols);
  const scan4h = useScan(market, "4h", symbols);
  const scan1d = useScan(market, "1d", timeframe === "1d" ? symbols : NO_SYMBOLS);
  const scan = { "15m": scan15m, "1h": scan1h, "4h": scan4h, "1d": scan1d }[timeframe];
  const favKeys = useFavoriteKeys();

  const changeTf = (tf: Timeframe) => {
    setTimeframe(tf);
    router.replace(`${pathname}?tf=${tf}`, { scroll: false });
  };

  // Live prices only drive what is on screen, so they are merged per page (see below).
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
          "15m": scan15m.results[m.symbol],
          "1h": scan1h.results[m.symbol],
          "4h": scan4h.results[m.symbol],
        },
      })),
    [data, scan.results, scan15m.results, scan1h.results, scan4h.results],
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
      if (filter !== "all") return r.scan?.ok && r.scan.direction === filter;
      return true;
    });
  }, [rows, query, filter, favKeys, market]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const pageBase = useMemo(() => filtered.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE), [filtered, safePage]);
  // Subscribe to live prices only for the rows on the current page (max 100 streams instead of 500).
  const pageSymbols = useMemo(() => pageBase.map((r) => r.symbol), [pageBase]);
  const live = useLiveTickers(pageSymbols);
  const pageRows: CoinRow[] = useMemo(
    () =>
      pageBase.map((r) => {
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
    [pageBase, live],
  );

  const scanning = scan.progress.total > 0 && scan.progress.done < scan.progress.total;

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-semibold tracking-widest text-sky-400">{market.toUpperCase()} · TOOBIT</p>
          <h1 className="mt-1 text-2xl font-extrabold text-white sm:text-3xl">{MARKET_TITLE[market]}</h1>
          <p className="mt-1 text-sm text-slate-400">
            ۵۰۰ ارز برتر قابل معامله براساس حجم ۲۴ ساعته · تحلیل روی کندل‌های بسته‌شده تایم‌فریم {TIMEFRAME_LABEL[timeframe]}
          </p>
        </div>
        <TimeframeSelector value={timeframe} onChange={changeTf} />
      </section>

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label="ارزهای بررسی‌شده"
          value={stats.analysed}
          total={data?.items.length}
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

      <section className="glass rounded-2xl">
        <div className="flex flex-col gap-3 border-b border-white/5 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-sm">
            <svg viewBox="0 0 24 24" className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="11" cy="11" r="7" />
              <path d="M20 20l-3.5-3.5" strokeLinecap="round" />
            </svg>
            <input
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(0);
              }}
              placeholder="جست‌وجوی ارز… (BTC، ETH، …)"
              className="w-full rounded-xl border border-white/10 bg-black/30 py-2.5 pl-3 pr-9 text-sm text-white outline-none placeholder:text-slate-500 focus:border-sky-500/50"
            />
          </div>
          <div className="flex gap-1.5 text-xs">
            {(
              [
                ["all", "همه"],
                ["favorites", "★ علاقه‌مندی"],
                ["up", "صعودی"],
                ["down", "نزولی"],
                ["neutral", "خنثی"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                onClick={() => {
                  setFilter(k);
                  setPage(0);
                }}
                className={`rounded-lg px-3 py-1.5 font-semibold transition ${
                  filter === k ? "bg-white/15 text-white" : "text-slate-400 hover:bg-white/5 hover:text-white"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {error && !data ? (
          <div className="p-6">
            <ErrorState title="دریافت فهرست بازار ناموفق بود" message={error} onRetry={() => location.reload()} />
          </div>
        ) : loading && !data ? (
          <TableSkeleton />
        ) : (
          <>
            <CoinTable rows={pageRows} market={market} timeframe={timeframe} />
            {pageCount > 1 && (
              <Pagination page={safePage} pageCount={pageCount} total={filtered.length} onChange={setPage} />
            )}
          </>
        )}
      </section>

      {data && (
        <p className="text-center text-xs text-slate-500">
          {data.totalTradable} بازار فعال USDT در Toobit یافت شد · نمایش {data.items.length} مورد برتر · بدون ثبت هیچ سفارشی
        </p>
      )}
    </div>
  );
}

function Pagination({
  page,
  pageCount,
  total,
  onChange,
}: {
  page: number;
  pageCount: number;
  total: number;
  onChange: (p: number) => void;
}) {
  const go = (p: number) => {
    onChange(p);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const from = page * PAGE_SIZE + 1;
  const to = Math.min(total, (page + 1) * PAGE_SIZE);
  return (
    <div className="flex flex-col items-center justify-between gap-3 border-t border-white/5 p-4 text-xs sm:flex-row">
      <span className="text-slate-500">
        نمایش <span className="num text-slate-300">{from}–{to}</span> از <span className="num text-slate-300">{total}</span> ارز
      </span>
      <div className="flex items-center gap-1">
        <button
          onClick={() => go(page - 1)}
          disabled={page === 0}
          className="rounded-lg px-3 py-1.5 font-semibold text-slate-400 hover:bg-white/5 hover:text-white disabled:opacity-30"
        >
          → قبلی
        </button>
        {Array.from({ length: pageCount }, (_, i) => (
          <button
            key={i}
            onClick={() => go(i)}
            className={`num h-8 min-w-8 rounded-lg px-2 font-semibold transition ${
              i === page ? "bg-white/15 text-white" : "text-slate-400 hover:bg-white/5 hover:text-white"
            }`}
          >
            {i + 1}
          </button>
        ))}
        <button
          onClick={() => go(page + 1)}
          disabled={page >= pageCount - 1}
          className="rounded-lg px-3 py-1.5 font-semibold text-slate-400 hover:bg-white/5 hover:text-white disabled:opacity-30"
        >
          بعدی ←
        </button>
      </div>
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
