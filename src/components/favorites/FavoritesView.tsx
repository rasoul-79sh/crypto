"use client";

import Link from "next/link";
import { useMemo } from "react";
import { CoinTable, type CoinRow } from "@/components/dashboard/CoinTable";
import { ErrorState } from "@/components/ui/ErrorState";
import { StarIcon } from "@/components/ui/HeaderMenus";
import { useLiveTickers } from "@/hooks/useLiveTickers";
import { useMarkets } from "@/hooks/useMarkets";
import { useRsiReadings } from "@/hooks/useRsiReadings";
import { useScan } from "@/hooks/useScan";
import { useSignals } from "@/hooks/useSignals";
import { removeFavorite, useFavorites, type Favorite } from "@/lib/favorites";
import type { MarketType } from "@/lib/types";

const NO_SYMBOLS: string[] = [];
const TITLE: Record<MarketType, string> = { spot: "اسپات", futures: "فیوچرز (USDT-M)" };

/** /favorites — the starred coins of this browser, split by market, with live prices and trends. */
export function FavoritesView() {
  const favorites = useFavorites();
  const spot = favorites.filter((f) => f.market === "spot");
  const futures = favorites.filter((f) => f.market === "futures");

  return (
    <div className="space-y-6">
      <section>
        <p className="text-xs font-semibold tracking-widest text-amber-400">FAVORITES</p>
        <h1 className="mt-1 flex items-center gap-2 text-2xl font-extrabold text-white sm:text-3xl">
          <StarIcon className="h-7 w-7 text-amber-300" filled />
          علاقه‌مندی‌ها
        </h1>
        <p className="mt-1 text-sm text-slate-400">ارزهایی که ستاره زده‌اید، با قیمت زنده و روند ۱ ساعته، ۴ ساعته و روزانه. این لیست روی همین مرورگر ذخیره است.</p>
      </section>

      {favorites.length === 0 ? (
        <div className="glass rounded-2xl p-10 text-center text-sm leading-7 text-slate-400">
          هنوز ارزی اضافه نکرده‌اید. در جدول{" "}
          <Link href="/spot" className="text-sky-400 hover:underline">
            اسپات
          </Link>{" "}
          یا{" "}
          <Link href="/futures" className="text-sky-400 hover:underline">
            فیوچرز
          </Link>{" "}
          روی ستاره ☆ کنار هر ارز بزنید.
        </div>
      ) : (
        <>
          {futures.length > 0 && <MarketSection key="futures" market="futures" favorites={futures} />}
          {spot.length > 0 && <MarketSection key="spot" market="spot" favorites={spot} />}
        </>
      )}
    </div>
  );
}

function MarketSection({ market, favorites }: { market: MarketType; favorites: Favorite[] }) {
  const { data, error, loading } = useMarkets(market);
  const listed = useMemo(() => {
    const bySymbol = new Map((data?.items ?? []).map((m) => [m.symbol, m]));
    return favorites.map((f) => bySymbol.get(f.symbol)).filter((m): m is NonNullable<typeof m> => !!m);
  }, [data, favorites]);
  const missing = data ? favorites.filter((f) => !listed.some((m) => m.symbol === f.symbol)) : [];
  const symbols = useMemo(() => listed.map((m) => m.symbol), [listed]);

  const live = useLiveTickers(symbols);
  const s1h = useScan(market, "1h", symbols);
  const s4h = useScan(market, "4h", symbols);
  const s1d = useScan(market, "1d", symbols);

  const signals = useSignals(market === "spot" ? symbols : NO_SYMBOLS, NO_SYMBOLS, "4h");
  const rsi = useRsiReadings(listed, data?.updatedAt ?? 0, s4h.results, "4h", live);

  const rows: CoinRow[] = useMemo(
    () =>
      listed.map((m) => {
        const t = live[m.symbol];
        return {
          ...m,
          livePrice: t?.price ?? m.lastPrice,
          liveChange: t?.changePercent ?? m.changePercent24h,
          liveQuoteVolume: t && Number.isFinite(t.quoteVolume) ? t.quoteVolume : m.quoteVolume24h,
          isLive: !!t,
          scan: s4h.results[m.symbol],
          trends: { "1h": s1h.results[m.symbol], "4h": s4h.results[m.symbol], "1d": s1d.results[m.symbol] },
        };
      }),
    [listed, live, s1h.results, s4h.results, s1d.results],
  );

  return (
    <section className="glass-tall rounded-2xl">
      <div className="flex items-center justify-between border-b border-white/5 p-4">
        <h2 className="flex items-center gap-2 font-bold text-white">
          <span className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${market === "spot" ? "bg-sky-500/15 text-sky-300" : "bg-violet-500/15 text-violet-300"}`}>
            {market === "spot" ? "SPOT" : "FUTURES"}
          </span>
          {TITLE[market]}
          <span className="num text-sm font-normal text-slate-500">({favorites.length})</span>
        </h2>
        <Link href={`/${market}`} className="text-xs text-slate-400 hover:text-white">
          جدول کامل ←
        </Link>
      </div>
      {error && !data ? (
        <div className="p-6">
          <ErrorState title="دریافت فهرست بازار ناموفق بود" message={error} onRetry={() => location.reload()} />
        </div>
      ) : loading && !data ? (
        <div className="space-y-2 p-4">
          {favorites.map((f) => (
            <div key={f.symbol} className="h-12 animate-pulse rounded-lg bg-white/[0.04]" />
          ))}
        </div>
      ) : (
        <>
          {rows.length > 0 && <CoinTable rows={rows} market={market} timeframe="4h" rsi={rsi.live} signals={market === "spot" ? signals : undefined} />}
          {missing.length > 0 && (
            <ul className="border-t border-white/5 p-4 text-xs text-slate-500">
              {missing.map((f) => (
                <li key={f.symbol} className="flex items-center gap-2 py-1">
                  <b className="text-slate-300">{f.base}</b> ({f.symbol}) الان جزو ۵۰۰ ارز برتر این بازار نیست.
                  <button onClick={() => removeFavorite(f.market, f.symbol)} className="text-rose-300 hover:underline">
                    حذف
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
