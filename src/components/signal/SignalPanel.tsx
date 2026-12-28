"use client";

import { useState } from "react";
import { directionFor, requestNotificationPermission, unlockAudio } from "@/lib/alerts";
import { formatPrice } from "@/lib/format";
import { createAlert, useAlerts } from "@/lib/my-alerts";
import { MAX_HOLD, SETUP_LABEL, type Condition, type TradePlan } from "@/lib/signal/engine";
import { liveVerdict, maxEntry } from "@/lib/signal/positions";
import type { SpotSignal, Verdict } from "@/lib/signal/types";
import { TIMEFRAME_LABEL, TIMEFRAME_MS, type Timeframe } from "@/lib/types";

const LOOK: Record<Verdict, { title: string; box: string; text: string; icon: string }> = {
  buy: { title: "بخر", box: "border-emerald-500/40 bg-emerald-500/10", text: "text-emerald-300", icon: "✓" },
  wait: { title: "صبر کن", box: "border-amber-500/40 bg-amber-500/10", text: "text-amber-300", icon: "⏳" },
  avoid: { title: "نخر", box: "border-rose-500/40 bg-rose-500/10", text: "text-rose-300", icon: "✕" },
};

/** "۱۲ ساعت" / "۳ روز" for a number of candles. */
export function holdText(candles: number, tf: Timeframe): string {
  const hours = (candles * TIMEFRAME_MS[tf]) / 3_600_000;
  return hours < 48 ? `${Math.max(1, Math.round(hours)).toLocaleString("fa-IR")} ساعت` : `${Math.round(hours / 24).toLocaleString("fa-IR")} روز`;
}

const pct = (from: number, to: number) => `${to >= from ? "+" : ""}${((to / from - 1) * 100).toFixed(1)}%`;

/** What the closed candles said, corrected for where the price is right now. */
function liveView(s: SpotSignal, price: number): { verdict: Verdict; summary: string } {
  if (s.verdict === "buy" && s.plan) {
    const now = liveVerdict(s.verdict, s.plan, price);
    if (now === "avoid") return { verdict: "avoid", summary: "قیمت از زمان این سیگنال زیر حد ضرر رفته و سیگنال باطل شده است." };
    if (now === "wait") return { verdict: "wait", summary: "سیگنال خرید بود، ولی قیمت از نقطه ورود دور شده است. دنبال قیمت ندو و منتظر برگشت بمان." };
    return { verdict: "buy", summary: `روش: ${SETUP_LABEL[s.setup!]}. روند، جای خرید و سابقه این روش همه موافق‌اند.` };
  }
  if (s.verdict === "avoid") {
    const down = [
      s.trend === "down" && "روند این تایم‌فریم",
      s.higherTrend === "down" && "روند بزرگ‌تر",
      s.btcTrend === "down" && "روند بیت‌کوین",
    ].filter(Boolean);
    return { verdict: "avoid", summary: `${down.join(" و ")} نزولی است. در اسپات فقط از بالا رفتن قیمت سود می‌کنی، پس خرید خلاف روند پیشنهاد نمی‌شود.` };
  }
  if (s.plan && !s.pool) return { verdict: "wait", summary: "شرایط ورود جور است؛ سابقه این روش هنوز در حال بررسی است (چند ثانیه)." };
  if (s.plan) return { verdict: "wait", summary: "شکل نمودار برای خرید مناسب است، ولی همین روش در گذشته بعد از کارمزد سودده نبوده است." };
  if (!s.allowed) return { verdict: "wait", summary: "بازار روند مشخصی ندارد. تا وقتی روند صعودی نشده، خرید مزیتی ندارد." };
  return {
    verdict: "wait",
    summary: s.conditions.length ? "روند مشکلی ندارد، ولی الان جای خوبی برای خرید نیست. منتظر یکی از قیمت‌های زیر بمان." : "روند مشکلی ندارد، ولی الان نقطه ورود مناسبی دیده نمی‌شود.",
  };
}

export function SignalPanel({
  signal,
  error,
  base,
  price,
  tickSize,
  timeframe,
}: {
  signal: SpotSignal | null;
  error: string | null;
  base: string;
  price: number;
  tickSize: number;
  timeframe: Timeframe;
}) {
  if (!signal) {
    return (
      <section className="glass rounded-2xl p-4 text-sm text-slate-400 sm:p-5">
        {error ? <span className="text-rose-300">سیگنال آماده نشد: {error}</span> : "در حال بررسی روند، حمایت و مقاومت، کندل‌ها و سابقه این ارز…"}
      </section>
    );
  }
  const view = liveView(signal, price);
  const look = LOOK[view.verdict];
  const { estimate: est, stats, pool } = signal;
  const plan = signal.verdict === "buy" && view.verdict === "buy" ? signal.plan : null;
  const hold = stats.trades >= 5 && stats.medianHold ? stats.medianHold : (pool?.medianHold ?? stats.medianHold);

  return (
    <section className={`rounded-2xl border p-4 sm:p-5 ${look.box}`} aria-label="سیگنال خرید اسپات">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1 basis-64">
          <p className="text-[11px] text-slate-400">سیگنال اسپات {base} · تایم‌فریم {TIMEFRAME_LABEL[timeframe]}</p>
          <p className={`mt-1 text-3xl font-extrabold ${look.text}`}>
            {look.icon} {look.title}
          </p>
          <p className="mt-2 text-sm leading-7 text-slate-200">{view.summary}</p>
          {error && <p className="mt-1 text-[11px] text-rose-300">به‌روزرسانی ناموفق بود؛ این نتیجه آخرین تحلیل موجود است.</p>}
        </div>
        <Chance signal={signal} />
      </div>

      {plan && (
        <div className="mt-4 grid grid-cols-2 gap-2 lg:grid-cols-4">
          <Cell label="بخر تا قیمت" value={formatPrice(maxEntry(plan), tickSize)} note="بالاتر از این نخر" />
          <Cell label="هدف (بفروش)" value={formatPrice(plan.target, tickSize)} note={plan.atResistance ? "زیر مقاومت" : "۲ برابر ریسک"} change={pct(price, plan.target)} cls="text-emerald-300" />
          <Cell label="حد ضرر (بیا بیرون)" value={formatPrice(plan.stop, tickSize)} note={plan.underSupport ? "زیر حمایت" : "۲ برابر ATR"} change={pct(price, plan.stop)} cls="text-rose-300" />
          <Cell label="مدت نگه‌داری" value={hold ? `حدود ${holdText(hold, timeframe)}` : "نامشخص"} note={`حداکثر ${holdText(MAX_HOLD, timeframe)}`} text />
        </div>
      )}

      {view.verdict !== "buy" && signal.conditions.length > 0 && (
        <div className="mt-4 grid gap-2 md:grid-cols-2">
          {signal.conditions.map((c) => (
            <ConditionCard key={c.kind} c={c} base={base} symbol={signal.symbol} price={price} tickSize={tickSize} />
          ))}
        </div>
      )}
      {signal.recheckAbove !== null && (
        <p className="mt-3 rounded-xl bg-black/20 p-3 text-xs leading-6 text-slate-300">
          چه وقت دوباره نگاه کنم؟ اگر یک کندل {TIMEFRAME_LABEL[timeframe]} بالای <b className="num text-white">{formatPrice(signal.recheckAbove, tickSize)}</b> (آخرین سقف) بسته شد، ممکن است روند در حال عوض شدن باشد.
        </p>
      )}

      <h3 className="mt-4 text-xs font-bold text-slate-300">چرا؟</h3>
      <ul className="mt-2 grid gap-x-6 gap-y-1.5 text-xs leading-6 sm:grid-cols-2">
        {signal.checks.map((c) => (
          <li key={c.id} className="flex gap-2">
            <span className={`w-3 shrink-0 text-center font-bold ${c.ok === true ? "text-emerald-400" : c.ok === false ? "text-rose-400" : "text-slate-500"}`}>
              {c.ok === true ? "✓" : c.ok === false ? "✕" : "–"}
            </span>
            <span className="text-slate-400">
              <b className="text-slate-200">{c.label}:</b> {c.detail}
            </span>
          </li>
        ))}
      </ul>

      <details className="mt-3 text-[11px] leading-6 text-slate-400">
        <summary className="cursor-pointer py-1 text-slate-300">این درصد از کجا آمده؟</summary>
        همین قانون‌ها روی کندل‌های گذشته اجرا شده‌اند، بدون دیدن آینده: {base} <span className="num">{stats.trades}</span> موقعیت مشابه داشته و <span className="num">{stats.wins}</span> تای آن به هدف رسیده
        {pool ? (
          <>
            ؛ در ۸ ارز بزرگ <span className="num">{pool.wins}</span> از <span className="num">{pool.trades}</span>
          </>
        ) : null}
        . چون تعداد موقعیت‌های یک ارز کم است، عدد با نتیجه ارزهای بزرگ ترکیب می‌شود. میانگین نتیجه هر معامله بعد از کارمزد (فرض: ۰٫۱٪ در هر خرید و فروش)،{" "}
        <span className="num">{est.expectedR >= 0 ? "+" : ""}{est.expectedR.toFixed(2)}</span> برابر مقدار ریسک برآورد شده است. گذشته تضمین آینده نیست؛ فقط با پولی خرید کن که از دست دادنش برایت قابل تحمل است.
      </details>
    </section>
  );
}

function Chance({ signal }: { signal: SpotSignal }) {
  const { estimate: est, pool, stats, verdict, plan } = signal;
  const few = stats.trades + (pool?.trades ?? 0) < 20;
  const chance = Math.round(est.chance * 100);
  const need = Math.round(est.breakEven * 100);
  if (!pool) return <div className="w-full rounded-xl bg-black/20 p-3 text-xs text-slate-400 sm:w-56">درصد شانس در حال محاسبه از گذشته بازار…</div>;
  return (
    <div className="w-full rounded-xl bg-black/20 p-3 sm:w-56">
      <p className="text-[11px] text-slate-400">{plan ? "شانس رسیدن به هدف" : verdict === "avoid" ? "شانس این روش، فقط در روند صعودی" : "شانس، اگر شرط ورود کامل شود"}</p>
      <p className="num mt-0.5 text-right text-2xl font-extrabold text-white">{chance}%</p>
      <div className="relative mt-1.5 h-1.5 rounded-full bg-white/10" dir="ltr">
        <div className={`h-full rounded-full ${chance > need ? "bg-emerald-400" : "bg-rose-400"}`} style={{ width: `${chance}%` }} />
        <span className="absolute -top-1 h-3.5 w-0.5 bg-white" style={{ left: `${need}%` }} />
      </div>
      <p className="mt-1.5 text-[11px] leading-5 text-slate-400">
        برای سود کردن حداقل <span className="num text-slate-200">{need}%</span> لازم است، چون سود هر برد از ضرر هر باخت بزرگ‌تر است.
        {few && <span className="text-amber-300"> نمونه کم است؛ زیاد به این عدد تکیه نکن.</span>}
      </p>
    </div>
  );
}

function ConditionCard({ c, base, symbol, price, tickSize }: { c: Condition; base: string; symbol: string; price: number; tickSize: number }) {
  const alerts = useAlerts();
  const [failed, setFailed] = useState(false);
  const has = alerts.some((a) => a.market === "spot" && a.symbol === symbol && a.target === c.trigger && a.triggeredAt == null);
  const dip = c.kind !== "breakout";
  const reached = dip ? price <= c.trigger : price >= c.trigger;
  return (
    <div className="rounded-xl bg-black/20 p-3 text-xs leading-6 text-slate-300">
      <p className="font-bold text-white">
        {dip ? "اگر قیمت پایین آمد و رسید به" : "اگر قیمت بالا رفت و رد کرد از"} <span className="num text-sm text-sky-300">{formatPrice(c.trigger, tickSize)}</span>
      </p>
      <p className="mt-1">
        {dip
          ? `این‌جا ${c.kind === "ema" ? "میانگین متحرک EMA20 است؛ در روند صعودی، اصلاح قیمت معمولاً همین حوالی تمام می‌شود" : "حمایت است و ریسک کمتر می‌شود"}. فقط رسیدن قیمت کافی نیست: صبر کن یک کندل صعودی (بهتر: پین‌بار یا اینگالفینگ) بسته شود، بعد وارد شو.`
          : "این‌جا مقاومت یا سقف اخیر است. صبر کن یک کندل کامل بالای آن بسته شود؛ ورود امن‌تر وقتی است که قیمت برگردد و همان سطح نگهش دارد."}
      </p>
      <PlanLine plan={c.plan} tickSize={tickSize} />
      {reached ? (
        <p className="mt-1.5 text-amber-300">قیمت به این‌جا رسیده؛ منتظر بسته‌شدن کندل و سیگنال بعدی بمان.</p>
      ) : has ? (
        <p className="mt-1.5 text-emerald-300">🔔 وقتی برسد خبرت می‌کنم (سایت باید باز باشد)</p>
      ) : (
        <button
          type="button"
          onClick={async () => {
            unlockAudio();
            createAlert({ market: "spot", symbol, base, target: c.trigger, note: `سیگنال: ${directionFor(c.trigger, price) === "up" ? "شکست مقاومت" : "رسیدن به حمایت"}`, currentPrice: price });
            setFailed((await requestNotificationPermission()) === "denied");
          }}
          className="mt-2 rounded-lg border border-white/15 px-3 py-1.5 font-semibold text-white hover:bg-white/10"
        >
          🔔 وقتی رسید خبرم کن
        </button>
      )}
      {failed && <p className="text-rose-300">نوتیفیکیشن مرورگر بسته است؛ فقط با صدا و پیام داخل صفحه خبر می‌دهد.</p>}
    </div>
  );
}

function PlanLine({ plan, tickSize }: { plan: TradePlan; tickSize: number }) {
  return (
    <p className="mt-1 text-slate-400">
      هدف <span className="num text-emerald-300">{formatPrice(plan.target, tickSize)}</span> · حد ضرر <span className="num text-rose-300">{formatPrice(plan.stop, tickSize)}</span>
    </p>
  );
}

function Cell({ label, value, note, change, cls = "text-white", text }: { label: string; value: string; note: string; change?: string; cls?: string; text?: boolean }) {
  return (
    <div className="min-w-0 rounded-xl bg-black/20 p-3">
      <p className="text-[11px] text-slate-400">{label}</p>
      <p className={`mt-0.5 text-right font-bold ${text ? "text-sm leading-6" : "num text-base"} ${cls}`}>{value}</p>
      <p className="text-[11px] text-slate-500">
        {change && <span className="num text-slate-300">{change}</span>} {note}
      </p>
    </div>
  );
}
