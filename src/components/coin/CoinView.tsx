"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { CandleChart } from "@/components/chart/CandleChart";
import { AlertButton } from "@/components/alerts/AlertButton";
import { CoinAvatar } from "@/components/ui/CoinLogo";
import { StarIcon } from "@/components/ui/HeaderMenus";
import { favoriteKey, toggleFavorite, useFavoriteKeys } from "@/lib/favorites";
import { ErrorState } from "@/components/ui/ErrorState";
import { TimeframeSelector } from "@/components/ui/TimeframeSelector";
import { TrendBadge } from "@/components/ui/TrendBadge";
import { useCandles } from "@/hooks/useCandles";
import { useLiveTickers } from "@/hooks/useLiveTickers";
import { useMarkets } from "@/hooks/useMarkets";
import { analyzeCandles, type AnalysisResult } from "@/lib/analysis";
import { formatCompact, formatPercent, formatPrice } from "@/lib/format";
import { TIMEFRAME_LABEL, type MarketType, type Timeframe } from "@/lib/types";
import { CandleCountdown } from "./CandleCountdown";
import { LevelsPanel } from "./LevelsPanel";
import { TrendPanel } from "./TrendPanel";

export function CoinView({
  market,
  symbol,
  initialTimeframe,
}: {
  market: MarketType;
  symbol: string;
  initialTimeframe: Timeframe;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [timeframe, setTimeframe] = useState<Timeframe>(initialTimeframe);
  const markets = useMarkets(market);
  const info = markets.data?.items.find((m) => m.symbol === symbol) ?? null;
  const notListed = !!markets.data && !info;

  const liveMap = useLiveTickers(info ? [symbol] : []);
  const live = liveMap[symbol];

  const candles = useCandles(market, symbol, timeframe, info?.contractMultiplier ?? 1);
  const { closed, closedVersion } = candles;

  // Analysis runs on CLOSED candles only and is recomputed when a candle closes.
  const analysis = useMemo((): { result: AnalysisResult | null; error: string | null } => {
    if (closed.length === 0) return { result: null, error: null };
    try {
      return { result: analyzeCandles(closed, timeframe), error: null };
    } catch (err) {
      return { result: null, error: (err as Error).message };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [closedVersion, timeframe]);

  const changeTf = (tf: Timeframe) => {
    setTimeframe(tf);
    router.replace(`${pathname}?tf=${tf}`, { scroll: false });
  };

  const price = candles.forming?.close ?? live?.price ?? info?.lastPrice ?? Number.NaN;
  const change = live?.changePercent ?? info?.changePercent24h ?? Number.NaN;
  const quoteVol = live && Number.isFinite(live.quoteVolume) ? live.quoteVolume : info?.quoteVolume24h ?? Number.NaN;
  const tick = info?.tickSize ?? 0;

  if (markets.error && !markets.data) {
    return <ErrorState title="دریافت اطلاعات بازار ناموفق بود" message={markets.error} onRetry={() => location.reload()} />;
  }
  if (notListed) {
    return (
      <ErrorState
        title="این نماد در فهرست نیست"
        message={`${symbol} جزو ۱۰۰ ارز برتر قابل معامله بازار ${market === "spot" ? "اسپات" : "فیوچرز"} Toobit نیست یا در حال حاضر قابل معامله نیست.`}
      />
    );
  }

  return (
    <div className="space-y-5">
      <Link href={`/${market}?tf=${timeframe}`} className="inline-flex items-center gap-1 text-sm text-slate-400 hover:text-white">
        → بازگشت به داشبورد {market === "spot" ? "اسپات" : "فیوچرز"}
      </Link>

      {/* Header */}
      <section className="glass flex flex-col gap-5 rounded-2xl p-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-4">
          <CoinAvatar base={info?.base ?? symbol.slice(0, 3)} size={52} />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-extrabold text-white">{info?.name ?? symbol}</h1>
              <span className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${market === "spot" ? "bg-sky-500/15 text-sky-300" : "bg-violet-500/15 text-violet-300"}`}>
                {market === "spot" ? "SPOT" : "FUTURES · USDT-M"}
              </span>
              {info && <span className="num text-xs text-slate-500">#{info.rank}</span>}
              {info && <CoinActions market={market} symbol={symbol} base={info.base} name={info.name} price={price} tick={tick} />}
            </div>
            <p className="mt-0.5 text-sm text-slate-400" dir="ltr">
              {symbol}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-x-8 gap-y-3 sm:grid-cols-4">
          <Metric label="قیمت لحظه‌ای" value={formatPrice(price, tick)} big />
          <Metric
            label="تغییر ۲۴ ساعته"
            value={formatPercent(change)}
            cls={change >= 0 ? "text-emerald-400" : "text-rose-400"}
          />
          <Metric label="حجم ۲۴h (USDT)" value={formatCompact(quoteVol)} />
          <Metric label={`حجم ۲۴h (${info?.base ?? ""})`} value={formatCompact(info?.baseVolume24h ?? Number.NaN)} />
        </div>
      </section>

      {/* Toolbar */}
      <section className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <TimeframeSelector value={timeframe} onChange={changeTf} />
          {analysis.result && <TrendBadge direction={analysis.result.trend.direction} size="lg" />}
        </div>
        <CandleCountdown timeframe={timeframe} />
      </section>

      <div className="grid gap-5 xl:grid-cols-[1fr_380px]">
        {/* Chart */}
        <section className="glass overflow-hidden rounded-2xl">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-b border-white/5 px-4 py-2.5 text-[11px] text-slate-400">
            <span>تایم‌فریم: <b className="text-slate-200">{TIMEFRAME_LABEL[timeframe]}</b></span>
            <Legend color="bg-emerald-500" text="حمایت" box />
            <Legend color="bg-rose-500" text="مقاومت" box />
            <Legend color="bg-emerald-400" text="خط روند صعودی" />
            <Legend color="bg-rose-400" text="خط روند نزولی" />
            <span className="text-slate-500">کندل کم‌رنگ = در حال تشکیل · اسکرول برای زوم، کشیدن برای جابه‌جایی</span>
          </div>
          <div className="relative h-[560px]">
            {candles.error ? (
              <div className="absolute inset-0 grid place-items-center p-6">
                <ErrorState title="دریافت کندل‌ها ناموفق بود" message={candles.error} onRetry={candles.reload} />
              </div>
            ) : (
              <>
                <CandleChart
                  closed={closed}
                  forming={candles.forming}
                  analysis={analysis.result}
                  tickSize={tick}
                  resetKey={`${market}:${symbol}:${timeframe}`}
                />
                {candles.loading && closed.length === 0 && (
                  <div className="absolute inset-0 grid place-items-center text-sm text-slate-400">در حال دریافت کندل‌ها از Toobit…</div>
                )}
              </>
            )}
          </div>
        </section>

        {/* Side panels */}
        <aside className="space-y-5">
          {analysis.error ? (
            <div className="glass rounded-2xl p-5 text-sm text-amber-300">{analysis.error}</div>
          ) : analysis.result ? (
            <>
              <TrendPanel analysis={analysis.result} tickSize={tick} />
              <LevelsPanel analysis={analysis.result} tickSize={tick} price={price} />
            </>
          ) : (
            !candles.error && <div className="glass h-64 animate-pulse rounded-2xl" />
          )}
        </aside>
      </div>
    </div>
  );
}

function Metric({ label, value, cls = "text-white", big }: { label: string; value: string; cls?: string; big?: boolean }) {
  return (
    <div>
      <p className="text-[11px] text-slate-500">{label}</p>
      <p className={`num font-bold ${big ? "text-2xl" : "text-lg"} ${cls}`}>{value}</p>
    </div>
  );
}

function Legend({ color, text, box }: { color: string; text: string; box?: boolean }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={`${color} ${box ? "h-2.5 w-3.5 rounded-sm opacity-60" : "h-0.5 w-4"}`} />
      {text}
    </span>
  );
}

function CoinActions({
  market,
  symbol,
  base,
  name,
  price,
  tick,
}: {
  market: MarketType;
  symbol: string;
  base: string;
  name: string;
  price: number;
  tick: number | undefined;
}) {
  const isFav = useFavoriteKeys().has(favoriteKey(market, symbol));
  return (
    <span className="flex items-center gap-1">
      <button
        type="button"
        onClick={() => toggleFavorite({ market, symbol, base, name })}
        title={isFav ? "حذف از علاقه‌مندی‌ها" : "افزودن به علاقه‌مندی‌ها"}
        aria-pressed={isFav}
        className={`grid h-8 w-8 place-items-center rounded-lg transition hover:bg-white/5 ${isFav ? "text-amber-300" : "text-slate-500 hover:text-amber-200"}`}
      >
        <StarIcon className="h-5 w-5" filled={isFav} />
      </button>
      <AlertButton coin={{ market, symbol, base, price, tickSize: tick }} />
    </span>
  );
}
