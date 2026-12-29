"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { CandleChart, type ChartPlan } from "@/components/chart/CandleChart";
import { LineBadge } from "@/components/futures/bits";
import { FuturesPanel } from "@/components/futures/FuturesPanel";
import { PositionsPanel } from "@/components/signal/PositionsPanel";
import { SignalPanel } from "@/components/signal/SignalPanel";
import { AlertButton } from "@/components/alerts/AlertButton";
import { CoinAvatar } from "@/components/ui/CoinLogo";
import { StarIcon } from "@/components/ui/HeaderMenus";
import { favoriteKey, toggleFavorite, useFavoriteKeys } from "@/lib/favorites";
import { ErrorState } from "@/components/ui/ErrorState";
import { TimeframeSelector } from "@/components/ui/TimeframeSelector";
import { TrendBadge } from "@/components/ui/TrendBadge";
import { useCandles } from "@/hooks/useCandles";
import { useFuturesSignals } from "@/hooks/useFuturesSignals";
import { useHigherCandles } from "@/hooks/useHigherCandles";
import { useLiveTickers } from "@/hooks/useLiveTickers";
import { useMarkets } from "@/hooks/useMarkets";
import { useSpotSignal } from "@/hooks/useSpotSignal";
import { analyzeCandles, type AnalysisResult } from "@/lib/analysis";
import { ema, emaNext, rsi, rsiNext } from "@/lib/analysis/indicators";
import { detectReversals } from "@/lib/analysis/reversals";
import { buildHigher } from "@/lib/analysis/pivots";
import { rsiDataProblem } from "@/lib/candles";
import { EMA_PERIOD, useIndicatorSettings } from "@/lib/indicator-settings";
import { IndicatorToolbar } from "@/components/chart/IndicatorToolbar";
import { findTrendLines, hasTrendLines } from "@/lib/futures/trendlines";
import { verdictOf } from "@/lib/futures/view";
import { usePositions } from "@/lib/my-positions";
import { formatCompact, formatPercent, formatPrice } from "@/lib/format";
import { TIMEFRAME_LABEL, TIMEFRAME_MS, type MarketType, type Timeframe } from "@/lib/types";
import { CandleCountdown } from "./CandleCountdown";
import { LevelsPanel } from "./LevelsPanel";
import { ReversalsPanel } from "./ReversalsPanel";
import { TrendPanel } from "./TrendPanel";

const NO_SYMBOLS: string[] = [];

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
  const { closed } = candles;
  const higher = useHigherCandles(market, symbol, timeframe);
  const settings = useIndicatorSettings();
  const { sensitivity, maxPerSide } = settings.levels;

  // Analysis runs on CLOSED candles only and is recomputed when a candle closes.
  const analysis = useMemo((): { result: AnalysisResult | null; error: string | null } => {
    if (closed.length === 0) return { result: null, error: null };
    try {
      return {
        result: analyzeCandles(closed, timeframe, {
          srSensitivity: sensitivity,
          maxZonesPerSide: maxPerSide,
          higher: buildHigher(timeframe, closed, higher.candles),
        }),
        error: null,
      };
    } catch (err) {
      return { result: null, error: (err as Error).message };
    }
  }, [closed, timeframe, higher.candles, sensitivity, maxPerSide]);

  // Reversal candles. The chart marks the ones that turned the market or still may; the panel lists all.
  const { visible: reversalsOn, side: reversalSide } = settings.reversals;
  const allReversals = useMemo(() => detectReversals(closed), [closed]);
  const reversals = useMemo(
    () => (reversalSide === "both" ? allReversals : allReversals.filter((s) => s.direction === "up")),
    [allReversals, reversalSide],
  );
  const [focus, setFocus] = useState<{ time: number } | null>(null);
  // A candle picked in the panel is marked too, even if it failed.
  const chartReversals = useMemo(
    () => reversals.filter((s) => s.time === focus?.time || (reversalsOn && (s.status === "worked" || s.status === "pending"))),
    [reversals, reversalsOn, focus],
  );
  const markedCount = reversals.filter((s) => s.status === "worked" || s.status === "pending").length;
  const chartBox = useRef<HTMLDivElement>(null);

  // Buy / wait / avoid: spot only, because the rules only know buying.
  const isSpot = market === "spot";
  // Futures trend lines of 15m, 1h and 4h; other charts keep the line of the trend analysis.
  const trendLines = useMemo(() => (!isSpot && hasTrendLines(timeframe) ? findTrendLines(closed, timeframe) : null), [isSpot, timeframe, closed]);
  const { signal, error: signalError } = useSpotSignal(isSpot && info ? symbol : null, timeframe);
  const allPositions = usePositions();
  const positions = useMemo(() => (isSpot ? allPositions.filter((p) => p.symbol === symbol) : []), [allPositions, isSpot, symbol]);
  // Futures: buy / sell / wait / stay out, with the zone to wait for drawn on the chart.
  const wantsFutures = !isSpot && info !== null;
  const futuresSymbols = useMemo(() => (wantsFutures ? [symbol] : NO_SYMBOLS), [wantsFutures, symbol]);
  const futures = useFuturesSignals(futuresSymbols, NO_SYMBOLS, true);
  const futuresResult = isSpot ? undefined : futures.results[symbol];
  const livePrice = candles.forming?.close ?? live?.price ?? info?.lastPrice ?? Number.NaN;
  const futuresNow = verdictOf(futuresResult, livePrice);
  // New object only when what is drawn changes, not on every price tick.
  const drawnSignal = futuresNow?.signal ?? null;
  const drawnWait = futuresNow?.wait ?? null;
  const futuresView = useMemo(() => ({ signal: drawnSignal, wait: drawnWait }), [drawnSignal, drawnWait]);
  const chartCandles = useMemo(() => (candles.forming ? [...closed, candles.forming] : closed), [closed, candles.forming]);
  const firstCandle = closed[0]?.time ?? 0;
  const chartPlan = useMemo((): ChartPlan => {
    const plan: ChartPlan = { lines: [], boxes: [] };
    const open = positions.filter((p) => p.soldAt === null);
    const step = TIMEFRAME_MS[timeframe];
    for (const p of open) {
      const usd = `$${p.amount}`;
      plan.lines.push(
        { price: p.price, title: `خرید ${usd}`, tone: "entry" },
        { price: p.target, title: `هدف ${usd}`, tone: "target" },
        { price: p.stop, title: `حد ضرر ${usd}`, tone: "stop" },
      );
      plan.boxes.push({ from: Math.max(firstCandle, Math.floor(p.boughtAt / step) * step), entry: p.price, stop: p.stop, target: p.target });
    }
    const f = futuresView?.signal;
    const w = futuresView?.wait;
    if (f) {
      plan.lines.push(
        { price: f.entry, title: f.side === "long" ? "ورود LONG" : "ورود SHORT", tone: "entry" },
        { price: f.target, title: "حد سود", tone: "target" },
        { price: f.stop, title: "حد ضرر", tone: "stop" },
      );
      plan.boxes.push({ from: Math.max(firstCandle, Math.floor(f.time / step) * step), entry: f.entry, stop: f.stop, target: f.target });
    }
    if (w) {
      const act = w.side === "long" ? "خرید" : "فروش";
      plan.zones = [
        {
          low: w.zone.low,
          high: w.zone.high,
          side: w.side,
          text: w.reached ? `ناحیه ${act}: منتظر کندل برگشتی ۱۵ دقیقه` : `ناحیه ${act}: صبر کن تا قیمت به این‌جا برسد`,
          show: [w.stop, w.target],
        },
      ];
      plan.lines.push({ price: w.target, title: "حد سود احتمالی", tone: "target" }, { price: w.stop, title: "حد ضرر احتمالی", tone: "stop" });
    }
    if (!signal) return plan;
    if (signal.verdict === "buy" && signal.plan) {
      if (open.length === 0) {
        plan.lines.push(
          { price: signal.plan.entry, title: "ورود", tone: "entry" },
          { price: signal.plan.target, title: "هدف", tone: "target" },
          { price: signal.plan.stop, title: "حد ضرر", tone: "stop" },
        );
        plan.boxes.push({ from: signal.basedOnCandleTime, entry: signal.plan.entry, stop: signal.plan.stop, target: signal.plan.target });
      }
    } else {
      for (const c of signal.conditions) plan.lines.push({ price: c.trigger, title: c.kind === "breakout" ? "ورود با شکست" : "ورود در برگشت", tone: "wait" });
    }
    return plan;
  }, [positions, signal, futuresView, timeframe, firstCandle]);

  // Indicators: the closed part is computed once per candle, a live tick only adds one step.
  const formingClose = candles.forming?.close ?? null;
  const closes = useMemo(() => closed.map((c) => c.close), [closed]);
  const rsiPeriod = settings.rsi.period;
  const rsiBase = useMemo(() => {
    const problem = closed.length > 0 ? rsiDataProblem(closed, timeframe, rsiPeriod) : null;
    return problem ? { values: [], state: null, problem } : { ...rsi(closes, rsiPeriod), problem: null };
  }, [closed, closes, timeframe, rsiPeriod]);
  const rsiLive = rsiBase.state && formingClose !== null ? rsiNext(rsiBase.state, formingClose) : null;
  const emaValues = useMemo(() => ema(closes, EMA_PERIOD), [closes]);
  const emaLast = emaValues[emaValues.length - 1] ?? Number.NaN;
  const emaLive = Number.isFinite(emaLast) && formingClose !== null ? emaNext(emaLast, formingClose, EMA_PERIOD) : null;
  const rsiNow = rsiLive ?? rsiBase.values[rsiBase.values.length - 1] ?? Number.NaN;
  const emaNow = emaLive ?? emaLast;

  const changeTf = (tf: Timeframe) => {
    setTimeframe(tf);
    setFocus(null);
    router.replace(`${pathname}?tf=${tf}`, { scroll: false });
  };

  const price = livePrice;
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
        message={`${symbol} جزو ۵۰۰ ارز برتر قابل معامله بازار ${market === "spot" ? "اسپات" : "فیوچرز"} Toobit نیست یا در حال حاضر قابل معامله نیست.`}
      />
    );
  }

  return (
    <div className="space-y-4 sm:space-y-5">
      <Link href={`/${market}?tf=${timeframe}`} className="inline-flex items-center gap-1 text-sm text-slate-400 hover:text-white">
        → بازگشت به داشبورد {market === "spot" ? "اسپات" : "فیوچرز"}
      </Link>

      {/* Header */}
      <section className="glass flex flex-col gap-4 rounded-2xl p-4 sm:gap-5 sm:p-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-4">
          <CoinAvatar base={info?.base ?? symbol.slice(0, 3)} size={52} />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-extrabold text-white sm:text-2xl">{info?.name ?? symbol}</h1>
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

        <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4 sm:gap-x-8">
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

      {isSpot ? (
        <div className="grid items-start gap-4 sm:gap-5 xl:grid-cols-[minmax(0,1fr)_440px]">
          <SignalPanel signal={signal} error={signalError} base={info?.base ?? ""} price={price} tickSize={tick} timeframe={timeframe} />
          <PositionsPanel symbol={symbol} base={info?.base ?? ""} price={price} tickSize={tick} timeframe={timeframe} signal={signal} candles={chartCandles} positions={positions} />
        </div>
      ) : (
        <FuturesPanel
          result={futuresResult}
          verdict={futuresNow}
          error={futures.error}
          backtest={futures.backtest}
          base={info?.base ?? ""}
          price={price}
          tickSize={tick}
          onShowChart={() => {
            if (timeframe !== "15m") changeTf("15m");
            chartBox.current?.scrollIntoView({ behavior: "smooth", block: "start" });
          }}
        />
      )}

      <div className="grid gap-4 sm:gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
        {/* Chart */}
        <section className="glass overflow-hidden rounded-2xl">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-white/5 px-3 sm:gap-x-5 sm:px-4 py-2.5 text-[11px] text-slate-400">
            <span>تایم‌فریم: <b className="text-slate-200">{TIMEFRAME_LABEL[timeframe]}</b></span>
            <Legend color="bg-emerald-500" text="حمایت" box />
            <Legend color="bg-rose-500" text="مقاومت" box />
            <Legend color="bg-emerald-400" text="خط روند صعودی" />
            <Legend color="bg-rose-400" text="خط روند نزولی" />
            <Legend color="bg-amber-400" text="EMA 200" />
            <Legend color="bg-sky-400" text="کندل بازگشتی صعودی" box />
            <span className="text-slate-500">
              کندل کم‌رنگ = در حال تشکیل · <span className="hidden pointer-fine:inline">اسکرول برای زوم، کشیدن برای جابه‌جایی</span>
              <span className="pointer-fine:hidden">دو انگشت برای زوم، کشیدن افقی برای جابه‌جایی</span>
            </span>
          </div>
          <IndicatorToolbar
            settings={settings}
            rsiText={Number.isFinite(rsiNow) ? rsiNow.toFixed(1) : "—"}
            emaText={Number.isFinite(emaNow) ? formatPrice(emaNow, tick) : "—"}
            levelsText={analysis.result ? String(analysis.result.levels.supports.length + analysis.result.levels.resistances.length) : "—"}
            reversalsText={closed.length > 0 ? String(markedCount) : "—"}
          />
          {closed.length > 0 && (
            <DataNotes
              notes={[
                settings.rsi.visible && rsiBase.problem ? `RSI نمایش داده نشد: ${rsiBase.problem}` : null,
                settings.ema200.visible && closed.length < EMA_PERIOD
                  ? `EMA 200 حداقل ${EMA_PERIOD} کندل بسته لازم دارد؛ این ارز در این تایم‌فریم ${closed.length} کندل دارد.`
                  : null,
                settings.levels.visible && higher.failed.length > 0
                  ? `کندل‌های ${higher.failed.map((t) => TIMEFRAME_LABEL[t]).join(" و ")} دریافت نشد؛ سطوح فعلاً بدون تأیید آن‌ها محاسبه شده‌اند.`
                  : null,
              ]}
            />
          )}
          {/* Timeframe, trend and countdown, right on top of the candles */}
          <div ref={chartBox} className="flex scroll-mt-20 flex-wrap items-center gap-x-3 gap-y-2 border-b border-white/5 px-3 py-2.5 sm:px-4">
            <TimeframeSelector value={timeframe} onChange={changeTf} />
            {analysis.result && <TrendBadge direction={analysis.result.trend.direction} size="lg" />}
            <span className="ms-auto sm:order-last">
              <CandleCountdown timeframe={timeframe} />
            </span>
            {trendLines && closed.length > 0 && (
              <span className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
                خط روند:
                {trendLines.length > 0 ? trendLines.map((l) => <LineBadge key={l.direction} line={l} />) : " در این تایم‌فریم نیست"}
              </span>
            )}
          </div>
          <div
            className={`relative ${settings.rsi.visible ? "h-[max(440px,72svh)] sm:h-[720px]" : "h-[max(360px,60svh)] sm:h-[560px]"}`}
          >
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
                  ema={settings.ema200.visible ? { values: emaValues, live: emaLive } : null}
                  rsi={settings.rsi.visible ? { values: rsiBase.values, live: rsiLive } : null}
                  rsiPeriod={rsiPeriod}
                  showZones={settings.levels.visible}
                  trendLines={trendLines}
                  reversals={chartReversals}
                  focus={focus}
                  plan={chartPlan}
                />
                {candles.loading && closed.length === 0 && (
                  <div className="absolute inset-0 grid place-items-center text-sm text-slate-400">در حال دریافت کندل‌ها از Toobit…</div>
                )}
              </>
            )}
          </div>
        </section>

        {/* Side panels */}
        <aside className="min-w-0 space-y-4 sm:space-y-5">
          {analysis.error ? (
            <div className="glass rounded-2xl p-5 text-sm text-amber-300">{analysis.error}</div>
          ) : analysis.result ? (
            <>
              <ReversalsPanel
                signals={reversals}
                side={reversalSide}
                tickSize={tick}
                onSelect={(s) => {
                  setFocus({ time: s.time });
                  chartBox.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                }}
              />
              <TrendPanel analysis={analysis.result} tickSize={tick} title={isSpot ? undefined : "تشخیص روند"} lines={trendLines} />
              <LevelsPanel analysis={analysis.result} tickSize={tick} price={price} title={isSpot ? undefined : "حمایت و مقاومت"} />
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
      <p className={`num font-bold ${big ? "text-xl sm:text-2xl" : "text-base sm:text-lg"} ${cls}`}>{value}</p>
    </div>
  );
}

/** Honest notes about an indicator that could not be computed, instead of a wrong line. */
function DataNotes({ notes }: { notes: (string | null)[] }) {
  const shown = notes.filter((n) => n !== null);
  if (shown.length === 0) return null;
  return (
    <ul className="space-y-1 border-b border-white/5 bg-amber-500/[0.06] px-4 py-2 text-[11px] text-amber-300">
      {shown.map((n) => (
        <li key={n}>{n}</li>
      ))}
    </ul>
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
