"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import { CoinAvatar } from "@/components/ui/CoinLogo";
import { useMarkets } from "@/hooks/useMarkets";
import {
  PROXIMITY_THRESHOLDS,
  STAGE_LABEL,
  requestNotificationPermission,
  unlockAudio,
  type PriceAlert,
  type Proximity,
  type ProximityStage,
} from "@/lib/alerts";
import { formatPercent, formatPrice } from "@/lib/format";
import {
  clearTriggered,
  deleteAlert,
  priceKey,
  proximityFor,
  useAlertPrices,
  useAlerts,
  useHourlyMoves,
} from "@/lib/my-alerts";
import type { MarketSummary } from "@/lib/types";
import { ProximityMeter, STAGE_STYLE } from "./AlertBits";

const noopSubscribe = () => () => {};

const MARKET_TAG = { spot: "SPOT", futures: "FUT" } as const;
/** Futures and spot alerts are always listed in separate groups, never mixed. */
const MARKET_ORDER = ["futures", "spot"] as const;
const MARKET_NAME = { futures: "فیوچرز", spot: "اسپات" } as const;

function MarketHeading({ market, count }: { market: (typeof MARKET_ORDER)[number]; count: number }) {
  return (
    <h3 className="mb-2 flex items-center gap-2 px-1 text-sm font-bold text-white">
      <span className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${market === "spot" ? "bg-sky-500/15 text-sky-300" : "bg-violet-500/15 text-violet-300"}`}>
        {market === "spot" ? "SPOT" : "FUTURES"}
      </span>
      {MARKET_NAME[market]}
      <span className="num text-xs font-normal text-slate-500">({count})</span>
    </h3>
  );
}

export function AlertsView() {
  const alerts = useAlerts();
  const hourlyMoves = useHourlyMoves();
  const prices = useAlertPrices();
  const spot = useMarkets("spot");
  const futures = useMarkets("futures");

  const infoOf = useMemo(() => {
    const map = new Map<string, MarketSummary>();
    for (const m of spot.data?.items ?? []) map.set(priceKey("spot", m.symbol), m);
    for (const m of futures.data?.items ?? []) map.set(priceKey("futures", m.symbol), m);
    return (a: Pick<PriceAlert, "market" | "symbol">) => map.get(priceKey(a.market, a.symbol));
  }, [spot.data, futures.data]);

  const priceOf = (a: PriceAlert): number | undefined => prices[priceKey(a.market, a.symbol)] ?? infoOf(a)?.lastPrice;

  const active = alerts.filter((a) => a.triggeredAt == null);
  const fired = alerts.filter((a) => a.triggeredAt != null).sort((a, b) => (b.triggeredAt ?? 0) - (a.triggeredAt ?? 0));

  const withProx = active
    .map((a) => ({ alert: a, prox: proximityFor(a, priceOf(a), hourlyMoves) }))
    .sort((x, y) => (y.prox?.stage ?? 0) - (x.prox?.stage ?? 0) || (x.prox?.moves ?? Infinity) - (y.prox?.moves ?? Infinity));

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-semibold tracking-widest text-amber-400">ALERTS · فقط برای شما</p>
          <h1 className="mt-1 text-2xl font-extrabold text-white sm:text-3xl">هشدارهای قیمت من</h1>
          <p className="mt-1 text-sm text-slate-400">این هشدارها فقط روی همین مرورگر ذخیره می‌شوند و کس دیگری آن‌ها را نمی‌بیند. برای شنیدن هشدار، سایت باید باز باشد.</p>
        </div>
        <NotifyButton />
      </section>

        <section className="glass rounded-2xl">
          <div className="flex items-center justify-between border-b border-white/5 p-4">
            <h2 className="flex items-center gap-2 font-bold text-white">
              هشدارهای فعال
              <span className="num text-sm font-normal text-slate-500">({withProx.length})</span>
            </h2>
            <span className="text-[11px] text-slate-500">مرتب‌شده: نزدیک‌ترین بالا</span>
          </div>
          {withProx.length === 0 ? (
            <p className="p-10 text-center text-sm leading-7 text-slate-500">
              هشدار فعالی وجود ندارد.
              <br />
              برای گذاشتن هشدار، در جدول اسپات یا فیوچرز روی زنگوله 🔔 کنار هر ارز بزنید.
            </p>
          ) : (
            <div className="space-y-4 p-3">
              {MARKET_ORDER.map((m) => {
                const list = withProx.filter((x) => x.alert.market === m);
                return (
                  <div key={m}>
                    <MarketHeading market={m} count={list.length} />
                    {list.length === 0 ? (
                      <p className="rounded-xl border border-dashed border-white/5 px-4 py-3 text-xs text-slate-500">هشدار فعال {MARKET_NAME[m]} ندارد.</p>
                    ) : (
                      <ul className="space-y-2">
                        {list.map(({ alert, prox }) => (
                          <AlertRow
                            key={alert.id}
                            alert={alert}
                            prox={prox}
                            price={priceOf(alert)}
                            tick={infoOf(alert)?.tickSize}
                          />
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

      {fired.length > 0 && (
        <section className="glass rounded-2xl">
          <div className="flex items-center justify-between border-b border-white/5 p-4">
            <h2 className="font-bold text-white">
              فعال‌شده‌ها <span className="num text-sm font-normal text-slate-500">({fired.length})</span>
            </h2>
            <button onClick={() => clearTriggered()} className="text-xs text-slate-400 hover:text-white">
              پاک کردن همه فعال‌شده‌ها
            </button>
          </div>
          {MARKET_ORDER.map((m) => {
            const list = fired.filter((a) => a.market === m);
            if (list.length === 0) return null;
            return (
              <div key={m} className="px-3 pt-3 last:pb-3">
                <MarketHeading market={m} count={list.length} />
                <ul className="divide-y divide-white/5 rounded-xl border border-white/5">
                  {list.map((a) => (
                    <li key={a.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
                      <CoinAvatar base={a.base} size={26} />
                      <b className="text-white">{a.base}</b>
                      <span className="num text-slate-400">
                        {a.direction === "up" ? "▲" : "▼"} {formatPrice(a.target, infoOf(a)?.tickSize)}
                      </span>
                      <span className="text-xs text-emerald-300">
                        ✓ رسید{a.triggeredPrice ? <> در <span className="num">{formatPrice(a.triggeredPrice, infoOf(a)?.tickSize)}</span></> : null}
                      </span>
                      <span className="num mr-auto text-[11px] text-slate-500">{a.triggeredAt ? timeAgo(a.triggeredAt) : ""}</span>
                      <button onClick={() => deleteAlert(a.id)} className="rounded-md px-2 text-xs text-slate-500 hover:bg-rose-500/15 hover:text-rose-300">
                        حذف
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </section>
      )}

      <StageLegend />
    </div>
  );
}

/* ---------- one active alert ---------- */

function AlertRow({
  alert,
  prox,
  price,
  tick,
}: {
  alert: PriceAlert;
  prox: Proximity | null;
  price: number | undefined;
  tick: number | undefined;
}) {
  const stage = prox?.stage;
  const style = stage ? STAGE_STYLE[stage] : STAGE_STYLE[1];
  return (
    <li
      className={`grid items-center gap-x-4 gap-y-2 rounded-xl border bg-white/[0.02] p-3 sm:grid-cols-[minmax(150px,1.2fr)_1fr_1fr_auto] ${style.border} ${
        stage === 5 ? "card-alarm bg-red-500/[0.07]" : ""
      }`}
    >
      <Link href={`/${alert.market}/${encodeURIComponent(alert.symbol)}`} className="flex min-w-0 items-center gap-2.5">
        <CoinAvatar base={alert.base} size={34} />
        <span className="min-w-0">
          <span className="flex items-center gap-1.5">
            <b className="text-white">{alert.base}</b>
            <span className={`rounded px-1 text-[9px] font-bold ${alert.market === "spot" ? "bg-sky-500/15 text-sky-300" : "bg-violet-500/15 text-violet-300"}`}>
              {MARKET_TAG[alert.market]}
            </span>
          </span>
          <span className="block truncate text-[11px] text-slate-500">{alert.note}</span>
        </span>
      </Link>

      <div className="text-sm">
        <p className="text-[11px] text-slate-500">هدف</p>
        <p className={`num font-bold ${alert.direction === "up" ? "text-emerald-300" : "text-rose-300"}`}>
          {alert.direction === "up" ? "▲" : "▼"} {formatPrice(alert.target, tick)}
        </p>
        <p className="num text-[11px] text-slate-500">الان {price !== undefined ? formatPrice(price, tick) : "…"}</p>
      </div>

      <div >
        <ProximityMeter proximity={prox} />
        {prox && (
          <p className={`num mt-1 text-[11px] ${style.text}`}>
            فاصله {formatPercent(prox.distancePercent).replace("+", "")}
            {prox.normalised ? <span className="text-slate-500"> · ≈ {prox.moves < 10 ? prox.moves.toFixed(1) : Math.round(prox.moves)} برابر نوسان یک ساعت</span> : null}
          </p>
        )}
      </div>

      <div className="flex items-center justify-end gap-1">
        <Link
          href={`/${alert.market}/${encodeURIComponent(alert.symbol)}`}
          className="rounded-lg border border-white/10 px-2.5 py-1 text-xs text-slate-300 hover:text-white"
        >
          نمودار
        </Link>
        <button onClick={() => deleteAlert(alert.id)} className="rounded-lg px-2 py-1 text-xs text-slate-500 hover:bg-rose-500/15 hover:text-rose-300">
          حذف
        </button>
      </div>
    </li>
  );
}

function NotifyButton() {
  // Read through useSyncExternalStore so server and browser render the same first HTML.
  const initial = useSyncExternalStore(
    noopSubscribe,
    () => ("Notification" in window ? Notification.permission : "unsupported"),
    () => null,
  );
  const [asked, setAsked] = useState<string | null>(null);
  const state = asked ?? initial;
  const setState = setAsked;
  if (state === "granted") return <span className="text-xs text-emerald-300">🔔 صدا و نوتیفیکیشن فعال است</span>;
  return (
    <button
      onClick={async () => {
        unlockAudio();
        setState(await requestNotificationPermission());
      }}
      className="rounded-xl border border-amber-400/40 bg-amber-400/10 px-4 py-2 text-sm font-semibold text-amber-200 hover:bg-amber-400/20"
    >
      {state === "denied" ? "نوتیفیکیشن در مرورگر بسته است (فقط صدا)" : "🔔 فعال کردن صدا و نوتیفیکیشن"}
    </button>
  );
}

/* ---------- legend ---------- */

function StageLegend() {
  const [t1, t2, t3, t4] = PROXIMITY_THRESHOLDS;
  const ranges: Record<ProximityStage, string> = {
    1: `بیشتر از ${t1} برابر`,
    2: `${t2} تا ${t1} برابر`,
    3: `${t3} تا ${t2} برابر`,
    4: `${t4} تا ${t3} برابر`,
    5: `کمتر از ${t4} برابر`,
  };
  return (
    <section className="glass rounded-2xl p-4 text-sm">
      <h2 className="mb-2 font-bold text-white">۵ مرحله نزدیک شدن به قیمت هدف</h2>
      <p className="mb-3 text-xs leading-6 text-slate-400">
        چون هر ارز مقیاس حرکت خودش را دارد (یکی ده دلار ده دلار، یکی چند سنت چند سنت)، فاصله با «نوسان معمول یک ساعتِ همان ارز» سنجیده
        می‌شود: میانگین فاصله سقف تا کف ۴۸ کندل یک ساعته اخیر. مرحله ۵ یعنی قیمت در حد یک کندل یک ساعته معمولی با هدف فاصله دارد.
      </p>
      <ul className="grid gap-2 sm:grid-cols-5">
        {([1, 2, 3, 4, 5] as const).map((s) => (
          <li key={s} className={`rounded-xl border bg-white/[0.02] p-2.5 ${STAGE_STYLE[s].border}`}>
            <span className="flex items-center gap-2">
              <span className={`h-3 w-3 rounded-full ${STAGE_STYLE[s].light} ${s === 5 ? "light-pulse" : ""}`} />
              <b className={STAGE_STYLE[s].text}>
                {s}. {STAGE_LABEL[s]}
              </b>
            </span>
            <span className="mt-1 block text-[11px] text-slate-500">{ranges[s]} نوسان یک ساعت</span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-[11px] text-slate-500">تا وقتی نوسان یک ارز هنوز محاسبه نشده (چند ثانیه اول)، فاصله موقتاً با ۱٪ قیمت سنجیده می‌شود.</p>
    </section>
  );
}

function timeAgo(t: number): string {
  const m = Math.round((Date.now() - t) / 60_000);
  if (m < 1) return "همین الان";
  if (m < 60) return `${m} دقیقه پیش`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} ساعت پیش`;
  return `${Math.round(h / 24)} روز پیش`;
}
