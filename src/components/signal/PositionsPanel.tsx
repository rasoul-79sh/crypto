"use client";

import { useState } from "react";
import { parsePriceInput } from "@/components/alerts/AlertButton";
import { useSpotSignal } from "@/hooks/useSpotSignal";
import { formatPrice, formatTime } from "@/lib/format";
import { addPosition, deletePosition, sellPosition } from "@/lib/my-positions";
import { makePlan } from "@/lib/signal/engine";
import { advise, deadlineOf, maxEntry, pnlOf, type Action, type Position } from "@/lib/signal/positions";
import type { SpotSignal } from "@/lib/signal/types";
import { TIMEFRAME_LABEL, type Candle, type Timeframe } from "@/lib/types";
import { holdText } from "./SignalPanel";

const money = (n: number) => `${n < 0 ? "−" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const signed = (n: number) => `${n > 0 ? "+" : ""}${money(n)}`;
const tone = (n: number) => (n >= 0 ? "text-emerald-400" : "text-rose-400");
const ACTION: Record<Action, string> = {
  sell: "border-rose-500/40 bg-rose-500/10 text-rose-300",
  careful: "border-amber-500/40 bg-amber-500/10 text-amber-300",
  hold: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
};

/** "I bought $100 of this": profit now, how long to hold, and hold / sell advice. */
export function PositionsPanel({
  symbol,
  base,
  price,
  tickSize,
  timeframe,
  signal,
  candles,
  positions,
}: {
  symbol: string;
  base: string;
  price: number;
  tickSize: number;
  timeframe: Timeframe;
  /** Signal of the timeframe on screen. */
  signal: SpotSignal | null;
  /** Candles on screen, closed ones and the forming one. */
  candles: Candle[];
  /** The user's buys of this coin, sold ones included. */
  positions: Position[];
}) {
  const open = positions.filter((p) => p.soldAt === null);
  const sold = positions.filter((p) => p.soldAt !== null).reverse();
  const total = open.reduce(
    (s, p) => {
      const r = pnlOf(p, price);
      return { amount: s.amount + p.amount, value: s.value + r.value, coins: s.coins + p.amount / p.price };
    },
    { amount: 0, value: 0, coins: 0 },
  );
  const realized = sold.reduce((s, p) => s + pnlOf(p, p.soldPrice!).profit, 0);

  return (
    <section className="glass rounded-2xl p-4 sm:p-5">
      <h2 className="font-bold text-white">خریدهای من از {base}</h2>
      <p className="mt-1 text-[11px] leading-5 text-slate-500">فقط یادداشت است و سفارشی در صرافی ثبت نمی‌شود. روی همین مرورگر ذخیره می‌شود و کس دیگری نمی‌بیند.</p>
      <BuyForm key={timeframe} symbol={symbol} base={base} price={price} tickSize={tickSize} timeframe={timeframe} signal={signal} />

      {open.length > 1 && (
        <p className="mt-3 rounded-xl bg-black/20 p-3 text-xs leading-6 text-slate-300">
          جمع {open.length.toLocaleString("fa-IR")} خرید: <b className="num text-white">{money(total.amount)}</b> با میانگین قیمت <b className="num text-white">{formatPrice(total.amount / total.coins, tickSize)}</b> · الان{" "}
          <b className="num text-white">{money(total.value)}</b> · <b className={`num ${tone(total.value - total.amount)}`}>{signed(total.value - total.amount)}</b>
        </p>
      )}
      <ul className="mt-3 space-y-3">
        {open.map((p) => (
          <OpenPosition key={p.id} p={p} price={price} tickSize={tickSize} shownTf={timeframe} shownSignal={signal} candles={candles} />
        ))}
      </ul>

      {sold.length > 0 && (
        <details className="mt-3 text-xs text-slate-400">
          <summary className="cursor-pointer py-1">
            فروخته‌شده‌ها ({sold.length.toLocaleString("fa-IR")}) · نتیجه <b className={`num ${tone(realized)}`}>{signed(realized)}</b>
          </summary>
          <ul className="mt-2 space-y-1.5">
            {sold.map((p) => {
              const r = pnlOf(p, p.soldPrice!);
              return (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-black/20 px-3 py-2">
                  <span className="num">
                    {money(p.amount)} · {formatPrice(p.price, tickSize)} → {formatPrice(p.soldPrice!, tickSize)}
                  </span>
                  <span className={`num font-bold ${tone(r.profit)}`}>
                    {signed(r.profit)} ({r.percent.toFixed(1)}%)
                  </span>
                  <DeleteButton id={p.id} />
                </li>
              );
            })}
          </ul>
        </details>
      )}
    </section>
  );
}

function BuyForm({ symbol, base, price, tickSize, timeframe, signal }: { symbol: string; base: string; price: number; tickSize: number; timeframe: Timeframe; signal: SpotSignal | null }) {
  const [amount, setAmount] = useState("100");
  /** Empty = the live price at the moment of the click. */
  const [paid, setPaid] = useState("");
  const usd = parsePriceInput(amount);
  const at = paid.trim() === "" ? price : parsePriceInput(paid);
  const ready = signal !== null && usd > 0 && Number.isFinite(usd) && at > 0 && Number.isFinite(at);
  const plan = ready ? planFor(signal, at) : null;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ready || !plan) return;
    const own = signal.plan !== null && plan.stop === signal.plan.stop;
    addPosition({ symbol, base, amount: usd, price: at, timeframe, stop: plan.stop, target: plan.target, setup: own ? signal.setup : null });
    setPaid("");
  };

  return (
    <form onSubmit={submit} className="mt-3 rounded-xl border border-white/10 bg-black/20 p-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <label className="text-[11px] text-slate-400">
          چند دلار خریدی؟
          <input dir="ltr" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className={FIELD} />
        </label>
        <label className="text-[11px] text-slate-400">
          به چه قیمتی؟
          <input dir="ltr" inputMode="decimal" value={paid} onChange={(e) => setPaid(e.target.value)} placeholder={formatPrice(price, tickSize)} className={FIELD} />
        </label>
        <button type="submit" disabled={!ready} className="col-span-2 h-11 rounded-xl bg-emerald-500 px-5 text-sm font-bold text-black transition hover:bg-emerald-400 disabled:opacity-40 sm:col-span-1">
          خریدم، ثبت کن
        </button>
      </div>
      {plan && (
        <p className="mt-2 text-[11px] leading-5 text-slate-400">
          اگر به هدف برسد حدود <b className="num text-emerald-400">{signed(pnlOf({ amount: usd, price: at }, plan.target).profit)}</b>، اگر به حد ضرر بخورد حدود{" "}
          <b className="num text-rose-400">{signed(pnlOf({ amount: usd, price: at }, plan.stop).profit)}</b>
          {signal && signal.verdict !== "buy" && <span className="text-amber-300"> · الان سیگنال خرید نیست.</span>}
        </p>
      )}
    </form>
  );
}

const FIELD = "num mt-1 h-11 w-full rounded-xl border border-white/10 bg-black/30 px-3 text-base text-white outline-none placeholder:text-slate-500 focus:border-emerald-500/50";

/** The signal's own plan when bought near it; otherwise the same rules applied to the price paid. */
function planFor(s: SpotSignal, at: number) {
  if (s.verdict === "buy" && s.plan && at > s.plan.stop && at <= maxEntry(s.plan)) return { stop: s.plan.stop, target: s.plan.target };
  return makePlan(at, s.supports, s.resistances, s.atr, s.recentLow);
}

function OpenPosition({ p, price, tickSize, shownTf, shownSignal, candles }: { p: Position; price: number; tickSize: number; shownTf: Timeframe; shownSignal: SpotSignal | null; candles: Candle[] }) {
  // A buy keeps being judged on the timeframe it was made on.
  const own = useSpotSignal(p.timeframe === shownTf ? null : p.symbol, p.timeframe);
  const signal = p.timeframe === shownTf ? shownSignal : own.signal;
  if (!(price > 0)) return <li className="text-xs text-slate-500">در انتظار قیمت…</li>;
  const r = pnlOf(p, price);
  const a = advise(p, price, signal, candles);
  const progress = Math.min(100, Math.max(0, ((price - p.stop) / (p.target - p.stop)) * 100));
  const entryAt = Math.min(100, Math.max(0, ((p.price - p.stop) / (p.target - p.stop)) * 100));
  const typical = signal ? (signal.stats.trades >= 5 && signal.stats.medianHold ? signal.stats.medianHold : signal.pool?.medianHold) : null;
  return (
    <li className="rounded-xl border border-white/10 bg-black/20 p-3 text-xs">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-slate-400">
          <b className="num text-sm text-white">{money(p.amount)}</b> در قیمت <span className="num text-slate-200">{formatPrice(p.price, tickSize)}</span> · {formatTime(p.boughtAt)} · {TIMEFRAME_LABEL[p.timeframe]}
        </span>
        <span className={`num text-lg font-extrabold ${tone(r.profit)}`}>
          {signed(r.profit)} <span className="text-xs">({r.percent >= 0 ? "+" : ""}{r.percent.toFixed(2)}%)</span>
        </span>
      </div>

      <div className={`mt-2.5 rounded-xl border p-3 ${ACTION[a.action]}`}>
        <p className="text-base font-extrabold">{a.title}</p>
        <p className="mt-0.5 leading-6 text-slate-200">{a.reason}</p>
      </div>

      <div className="relative mt-4 h-2 rounded-full bg-gradient-to-r from-rose-500/50 via-slate-500/30 to-emerald-500/50" dir="ltr">
        <span className="absolute -top-0.5 h-3 w-0.5 bg-slate-300" style={{ left: `${entryAt}%` }} title="قیمت خرید" />
        <span className="absolute -top-1 h-4 w-4 -translate-x-1/2 rounded-full border-2 border-black bg-white" style={{ left: `${progress}%` }} title="قیمت فعلی" />
      </div>
      <div className="mt-2 flex justify-between text-[11px]" dir="ltr">
        <span className="text-rose-300" dir="rtl">حد ضرر <span className="num">{formatPrice(p.stop, tickSize)}</span></span>
        <span className="text-emerald-300" dir="rtl">هدف <span className="num">{formatPrice(p.target, tickSize)}</span></span>
      </div>
      <p className="mt-2 leading-6 text-slate-400">
        تا رسیدن به <span className="num text-emerald-300">{formatPrice(p.target, tickSize)}</span> صبر کن
        {typical ? `؛ معامله‌های موفق مشابه معمولاً حدود ${holdText(typical, p.timeframe)} طول کشیده‌اند` : ""}. اگر تا {formatTime(deadlineOf(p))} نرسید، خارج شو.
      </p>
      <div className="mt-2 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => window.confirm(`فروش با قیمت ${formatPrice(price, tickSize)} ثبت شود؟`) && sellPosition(p.id, price)}
          className="rounded-lg border border-white/15 px-3 py-2 font-semibold text-white hover:bg-white/10"
        >
          فروختم (با قیمت الان)
        </button>
        <DeleteButton id={p.id} />
      </div>
    </li>
  );
}

function DeleteButton({ id }: { id: string }) {
  return (
    <button type="button" onClick={() => window.confirm("این مورد برای همیشه پاک شود؟") && deletePosition(id)} className="rounded-lg px-2 py-1.5 text-slate-500 hover:bg-rose-500/15 hover:text-rose-300">
      حذف
    </button>
  );
}
