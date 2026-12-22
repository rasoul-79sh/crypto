"use client";

import Link from "next/link";
import { useMemo, useState, useSyncExternalStore } from "react";
import { CoinAvatar } from "@/components/ui/CoinLogo";
import { ErrorState } from "@/components/ui/ErrorState";
import { useMarkets } from "@/hooks/useMarkets";
import {
  ALERT_CATEGORY_IDS,
  PROXIMITY_THRESHOLDS,
  STAGE_LABEL,
  clearLegacyAlerts,
  requestNotificationPermission,
  unlockAudio,
  useLegacyAlerts,
  type AlertCategoryId,
  type PriceAlert,
  type Proximity,
  type ProximityStage,
} from "@/lib/alerts";
import { formatPercent, formatPrice } from "@/lib/format";
import {
  clearTriggered,
  createAlert,
  deleteAlert,
  priceKey,
  proximityFor,
  renameCategory,
  toggleWatchedCategory,
  updateAlert,
  useAlertPrices,
  useCategoryName,
  useSharedAlerts,
  useWatchedCategories,
} from "@/lib/shared-alerts";
import type { MarketSummary } from "@/lib/types";
import { CATEGORY_COLOR, CategoryDot, ProximityMeter, STAGE_STYLE } from "./AlertBits";
import { CategoryPicker } from "./AlertButton";

const noopSubscribe = () => () => {};

type CatFilter = "all" | AlertCategoryId;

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
  const shared = useSharedAlerts();
  const prices = useAlertPrices();
  const categoryName = useCategoryName();
  const watched = useWatchedCategories();
  const spot = useMarkets("spot");
  const futures = useMarkets("futures");
  const [filter, setFilter] = useState<CatFilter>("all");

  const infoOf = useMemo(() => {
    const map = new Map<string, MarketSummary>();
    for (const m of spot.data?.items ?? []) map.set(priceKey("spot", m.symbol), m);
    for (const m of futures.data?.items ?? []) map.set(priceKey("futures", m.symbol), m);
    return (a: Pick<PriceAlert, "market" | "symbol">) => map.get(priceKey(a.market, a.symbol));
  }, [spot.data, futures.data]);

  const priceOf = (a: PriceAlert): number | undefined => prices[priceKey(a.market, a.symbol)] ?? infoOf(a)?.lastPrice;

  const active = shared.alerts.filter((a) => a.triggeredAt == null);
  const fired = shared.alerts.filter((a) => a.triggeredAt != null).sort((a, b) => (b.triggeredAt ?? 0) - (a.triggeredAt ?? 0));

  const withProx = active
    .map((a) => ({ alert: a, prox: proximityFor(a, priceOf(a), shared.hourlyMoves) }))
    .sort((x, y) => (y.prox?.stage ?? 0) - (x.prox?.stage ?? 0) || (x.prox?.moves ?? Infinity) - (y.prox?.moves ?? Infinity));

  const visible = withProx.filter((x) => filter === "all" || x.alert.category === filter);
  const visibleFired = fired.filter((a) => filter === "all" || a.category === filter);

  const perCategory = (id: AlertCategoryId) => {
    const list = withProx.filter((x) => x.alert.category === id);
    return { count: list.length, hot: list.filter((x) => (x.prox?.stage ?? 0) >= 4).length };
  };

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-semibold tracking-widest text-amber-400">ALERTS · مشترک برای همه</p>
          <h1 className="mt-1 text-2xl font-extrabold text-white sm:text-3xl">هشدارهای قیمت گروه</h1>
          <p className="mt-1 text-sm text-slate-400">هر کسی این سایت را باز کند همین هشدارها را می‌بیند. هر عضو فقط دسته خودش را دنبال کند.</p>
        </div>
        <NotifyButton />
      </section>

      {/* Categories */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <button
          onClick={() => setFilter("all")}
          className={`glass rounded-2xl p-4 text-right transition ${filter === "all" ? "ring-2 ring-white/40" : "hover:bg-white/[0.04]"}`}
        >
          <span className="flex items-center gap-1.5">
            {ALERT_CATEGORY_IDS.map((id) => (
              <CategoryDot key={id} id={id} size={12} />
            ))}
          </span>
          <p className="mt-3 font-bold text-white">همه دسته‌ها</p>
          <p className="num mt-0.5 text-xs text-slate-400">{active.length} هشدار فعال</p>
        </button>
        {ALERT_CATEGORY_IDS.map((id) => (
          <CategoryCard
            key={id}
            id={id}
            name={categoryName(id)}
            selected={filter === id}
            onSelect={() => setFilter(id)}
            stats={perCategory(id)}
            watched={watched.includes(id)}
          />
        ))}
      </section>

      <LegacyImport />

      {shared.error && !shared.loaded ? (
        <ErrorState title="دریافت هشدارها ناموفق بود" message={shared.error} onRetry={() => location.reload()} />
      ) : (
        <section className="glass rounded-2xl">
          <div className="flex items-center justify-between border-b border-white/5 p-4">
            <h2 className="flex items-center gap-2 font-bold text-white">
              {filter !== "all" && <CategoryDot id={filter} size={14} />}
              هشدارهای فعال {filter === "all" ? "" : `· ${categoryName(filter)}`}
              <span className="num text-sm font-normal text-slate-500">({visible.length})</span>
            </h2>
            <span className="text-[11px] text-slate-500">مرتب‌شده: نزدیک‌ترین بالا</span>
          </div>
          {!shared.loaded ? (
            <div className="space-y-2 p-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-16 animate-pulse rounded-xl bg-white/[0.04]" />
              ))}
            </div>
          ) : visible.length === 0 ? (
            <p className="p-10 text-center text-sm leading-7 text-slate-500">
              هشدار فعالی {filter === "all" ? "" : "در این دسته "}وجود ندارد.
              <br />
              برای گذاشتن هشدار، در جدول اسپات یا فیوچرز روی زنگوله 🔔 کنار هر ارز بزنید.
            </p>
          ) : (
            <div className="space-y-4 p-3">
              {MARKET_ORDER.map((m) => {
                const list = visible.filter((x) => x.alert.market === m);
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
                            categoryName={categoryName(alert.category)}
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
      )}

      {visibleFired.length > 0 && (
        <section className="glass rounded-2xl">
          <div className="flex items-center justify-between border-b border-white/5 p-4">
            <h2 className="font-bold text-white">
              فعال‌شده‌ها <span className="num text-sm font-normal text-slate-500">({visibleFired.length})</span>
            </h2>
            <button onClick={() => void clearTriggered()} className="text-xs text-slate-400 hover:text-white">
              پاک کردن همه فعال‌شده‌ها
            </button>
          </div>
          {MARKET_ORDER.map((m) => {
            const list = visibleFired.filter((a) => a.market === m);
            if (list.length === 0) return null;
            return (
              <div key={m} className="px-3 pt-3 last:pb-3">
                <MarketHeading market={m} count={list.length} />
                <ul className="divide-y divide-white/5 rounded-xl border border-white/5">
                  {list.map((a) => (
                    <li key={a.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
                      <CategoryDot id={a.category} title={categoryName(a.category)} />
                      <CoinAvatar base={a.base} size={26} />
                      <b className="text-white">{a.base}</b>
                      <span className="num text-slate-400">
                        {a.direction === "up" ? "▲" : "▼"} {formatPrice(a.target, infoOf(a)?.tickSize)}
                      </span>
                      <span className="text-xs text-emerald-300">
                        ✓ رسید{a.triggeredPrice ? <> در <span className="num">{formatPrice(a.triggeredPrice, infoOf(a)?.tickSize)}</span></> : null}
                      </span>
                      <span className="num mr-auto text-[11px] text-slate-500">{a.triggeredAt ? timeAgo(a.triggeredAt) : ""}</span>
                      <button onClick={() => void deleteAlert(a.id)} className="rounded-md px-2 text-xs text-slate-500 hover:bg-rose-500/15 hover:text-rose-300">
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

/* ---------- category card ---------- */

function CategoryCard({
  id,
  name,
  selected,
  onSelect,
  stats,
  watched,
}: {
  id: AlertCategoryId;
  name: string;
  selected: boolean;
  onSelect: () => void;
  stats: { count: number; hot: number };
  watched: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(name);
  const c = CATEGORY_COLOR[id];
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(e) => e.key === "Enter" && onSelect()}
      className={`glass cursor-pointer rounded-2xl border p-4 transition ${selected ? `${c.soft} ring-2 ${c.ring}` : "hover:bg-white/[0.04]"}`}
    >
      <div className="flex items-center justify-between">
        <CategoryDot id={id} size={26} />
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            unlockAudio();
            toggleWatchedCategory(id);
          }}
          title={watched ? "صدا و نوتیفیکیشن این دسته برای من روشن است" : "صدا و نوتیفیکیشن این دسته برای من خاموش است"}
          className={`rounded-lg px-2 py-1 text-[11px] font-semibold transition ${
            watched ? "bg-white/10 text-white" : "text-slate-500 hover:bg-white/5"
          }`}
        >
          {watched ? "🔔 دنبال می‌کنم" : "🔕 دنبال نمی‌کنم"}
        </button>
      </div>
      {editing ? (
        <form
          className="mt-3 flex gap-1"
          onClick={(e) => e.stopPropagation()}
          onSubmit={async (e) => {
            e.preventDefault();
            if (draft.trim()) await renameCategory(id, draft.trim());
            setEditing(false);
          }}
        >
          <input
            autoFocus
            value={draft}
            maxLength={40}
            onChange={(e) => setDraft(e.target.value)}
            className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/30 px-2 py-1 text-sm text-white outline-none"
          />
          <button className="rounded-lg bg-white/10 px-2 text-xs text-white">ذخیره</button>
        </form>
      ) : (
        <p className={`mt-3 flex items-center gap-1.5 font-bold ${c.text}`}>
          {name}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setDraft(name);
              setEditing(true);
            }}
            className="text-[11px] font-normal text-slate-500 hover:text-white"
            title="تغییر نام دسته"
          >
            ✎
          </button>
        </p>
      )}
      <p className="num mt-0.5 text-xs text-slate-400">
        {stats.count} هشدار فعال
        {stats.hot > 0 && <span className="mr-1.5 font-bold text-red-300">· {stats.hot} نزدیک</span>}
      </p>
    </div>
  );
}

/* ---------- one active alert ---------- */

function AlertRow({
  alert,
  prox,
  price,
  tick,
  categoryName,
}: {
  alert: PriceAlert;
  prox: Proximity | null;
  price: number | undefined;
  tick: number | undefined;
  categoryName: string;
}) {
  const stage = prox?.stage;
  const style = stage ? STAGE_STYLE[stage] : STAGE_STYLE[1];
  return (
    <li
      className={`grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2 rounded-xl border bg-white/[0.02] p-3 sm:grid-cols-[auto_minmax(150px,1.2fr)_1fr_1fr_auto] ${style.border} ${
        stage === 5 ? "card-alarm bg-red-500/[0.07]" : ""
      }`}
    >
      <CategoryDot id={alert.category} size={18} title={categoryName} />

      <Link href={`/${alert.market}/${encodeURIComponent(alert.symbol)}`} className="flex min-w-0 items-center gap-2.5">
        <CoinAvatar base={alert.base} size={34} />
        <span className="min-w-0">
          <span className="flex items-center gap-1.5">
            <b className="text-white">{alert.base}</b>
            <span className={`rounded px-1 text-[9px] font-bold ${alert.market === "spot" ? "bg-sky-500/15 text-sky-300" : "bg-violet-500/15 text-violet-300"}`}>
              {MARKET_TAG[alert.market]}
            </span>
          </span>
          <span className="block truncate text-[11px] text-slate-500">{alert.note || categoryName}</span>
        </span>
      </Link>

      <div className="col-span-2 text-sm sm:col-span-1">
        <p className="text-[11px] text-slate-500">هدف</p>
        <p className={`num font-bold ${alert.direction === "up" ? "text-emerald-300" : "text-rose-300"}`}>
          {alert.direction === "up" ? "▲" : "▼"} {formatPrice(alert.target, tick)}
        </p>
        <p className="num text-[11px] text-slate-500">الان {price !== undefined ? formatPrice(price, tick) : "…"}</p>
      </div>

      <div className="col-span-2 sm:col-span-1">
        <ProximityMeter proximity={prox} />
        {prox && (
          <p className={`num mt-1 text-[11px] ${style.text}`}>
            فاصله {formatPercent(prox.distancePercent).replace("+", "")}
            {prox.normalised ? <span className="text-slate-500"> · ≈ {prox.moves < 10 ? prox.moves.toFixed(1) : Math.round(prox.moves)} برابر نوسان یک ساعت</span> : null}
          </p>
        )}
      </div>

      <div className="col-span-2 flex items-center justify-end gap-1 sm:col-span-1">
        <select
            value={alert.category}
            onChange={(e) => void updateAlert(alert.id, { category: e.target.value as AlertCategoryId })}
            className="rounded-lg border border-white/10 bg-black/40 px-1.5 py-1 text-[11px] text-slate-300 outline-none"
            title="تغییر دسته"
          >
            {ALERT_CATEGORY_IDS.map((id) => (
              <option key={id} value={id}>
                {id === "blue" ? "🔵" : id === "red" ? "🔴" : id === "green" ? "🟢" : "🟡"}
              </option>
            ))}
        </select>
        <Link
          href={`/${alert.market}/${encodeURIComponent(alert.symbol)}`}
          className="rounded-lg border border-white/10 px-2.5 py-1 text-xs text-slate-300 hover:text-white"
        >
          نمودار
        </Link>
        <button onClick={() => void deleteAlert(alert.id)} className="rounded-lg px-2 py-1 text-xs text-slate-500 hover:bg-rose-500/15 hover:text-rose-300">
          حذف
        </button>
      </div>
    </li>
  );
}

/** Moves alerts saved only in this browser by the previous version into the shared list. */
function LegacyImport() {
  const legacy = useLegacyAlerts();
  const [busy, setBusy] = useState(false);
  const [category, setCategory] = useState<AlertCategoryId>("blue");
  const pending = legacy.filter((a) => a.triggeredAt == null);
  if (pending.length === 0) return null;
  return (
    <section className="rounded-2xl border border-sky-500/30 bg-sky-500/10 p-4 text-sm text-sky-100">
      <p className="mb-3">
        <span className="num">{pending.length}</span> هشدار از نسخه قبلی فقط روی همین مرورگر ذخیره شده بود. به کدام دسته منتقل شوند؟
      </p>
      <CategoryPicker value={category} onChange={setCategory} />
      <div className="mt-3 flex gap-2">
        <button
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            for (const a of pending) {
              try {
                await createAlert({ market: a.market, symbol: a.symbol, target: a.target, category, currentPrice: a.createdPrice });
              } catch {
                // e.g. coin no longer listed — skipped
              }
            }
            clearLegacyAlerts();
            setBusy(false);
          }}
          className="rounded-xl bg-sky-500 px-4 py-2 font-bold text-white hover:bg-sky-400 disabled:opacity-50"
        >
          انتقال به لیست مشترک
        </button>
        <button onClick={clearLegacyAlerts} className="rounded-xl px-4 py-2 text-slate-300 hover:bg-white/5">
          نادیده بگیر
        </button>
      </div>
    </section>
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
