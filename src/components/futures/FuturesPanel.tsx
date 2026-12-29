"use client";

import { useState } from "react";
import { formatPrice, formatTime } from "@/lib/format";
import { updateFutures, useFuturesSettings } from "@/lib/futures/settings";
import { FEE, SLIPPAGE } from "@/lib/futures/trade";
import type { BacktestComparison, FuturesResult, FuturesSignal, WaitPlan } from "@/lib/futures/types";
import { distanceTo, type Verdict } from "@/lib/futures/view";
import { BacktestBox } from "./BacktestBox";
import { fromEntry, RecordText, SIDE_LOOK, Strength } from "./bits";
import { WhyList } from "./WhyList";

const TITLE = { wait: "صبر کن", no: "وارد نشو" } as const;
const FRAME = { wait: "border-amber-500/40 bg-amber-500/[0.07]", no: "border-white/10 bg-white/[0.03]" } as const;
const TONE = { wait: "text-amber-300", no: "text-slate-300" } as const;

/** Buy / sell / wait / stay out for one futures coin, with the plan or the zone to wait for. */
export function FuturesPanel({
  result,
  verdict: v,
  error,
  backtest,
  base,
  price,
  tickSize,
  onShowChart,
}: {
  result: FuturesResult | undefined;
  verdict: Verdict | null;
  error: string | null;
  backtest: BacktestComparison | null;
  base: string;
  price: number;
  tickSize: number;
  onShowChart: () => void;
}) {
  if (!result?.ok || !v) {
    return (
      <section className="glass rounded-2xl p-4 text-sm text-slate-400 sm:p-5">
        {result && !result.ok ? (
          <span className="text-amber-300">{result.error}</span>
        ) : error ? (
          <span className="text-rose-300">سیگنال آماده نشد: {error}</span>
        ) : (
          "در حال بررسی روندها و ناحیه‌های این ارز…"
        )}
      </section>
    );
  }
  const s = v.signal;
  const look = s ? SIDE_LOOK[s.side] : null;
  const p = (x: number) => formatPrice(x, tickSize);

  return (
    <>
      <section className={`rounded-2xl border p-4 sm:p-5 ${look ? look.box : FRAME[v.action === "wait" ? "wait" : "no"]}`} aria-label="سیگنال فیوچرز">
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <div className="min-w-0 flex-1 basis-64">
            <p className="text-[11px] text-slate-400">سیگنال فیوچرز {base} · روند: روزانه و ۴ ساعته · ورود: ۱۵ دقیقه</p>
            <p className={`mt-1 text-3xl font-extrabold ${look ? look.text : TONE[v.action === "wait" ? "wait" : "no"]}`}>
              {look ? (
                <>
                  {look.act} <span dir="ltr">({look.name})</span>
                </>
              ) : (
                TITLE[v.action === "wait" ? "wait" : "no"]
              )}
            </p>
            {s && (
              <p className="mt-2 text-sm leading-7 text-slate-200">
                به این دلیل: <b className="text-white">{s.title}</b>
              </p>
            )}
            {v.wait && <WaitText wait={v.wait} price={price} p={p} />}
          </div>
          {s && (
            <div className="w-full rounded-xl bg-black/20 p-3 sm:w-56">
              <p className="text-[11px] text-slate-400">قدرت سیگنال از ۱۰۰ (درصد برد نیست)</p>
              <p className="mt-1 text-lg">
                <Strength value={s.strength} />
              </p>
              <ul className="mt-1.5 text-[11px] leading-5 text-slate-400">
                {s.parts.map((x) => (
                  <li key={x.name} className="flex justify-between">
                    {x.name}
                    <span className="num text-slate-300">
                      {x.points}/{x.max}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {s && (
          <div className="mt-4 grid grid-cols-2 gap-2 lg:grid-cols-4">
            <Box label="ورود" value={p(s.entry)} note={`${s.side === "long" ? "بالاتر" : "پایین‌تر"} از ${p(s.limit)} وارد نشو`} />
            <Box label="حد ضرر" value={p(s.stop)} note={fromEntry(s, s.stop)} cls="text-rose-300" />
            <Box label="حد سود" value={p(s.target)} note={`${fromEntry(s, s.target)} · ${s.targetName}`} cls="text-emerald-300" />
            <Box label="سود به ضرر (بعد از کارمزد)" value={`1:${s.rr.toFixed(1)}`} note={`کندل ${formatTime(s.time)}`} />
          </div>
        )}
        {v.wait && (
          <div className="mt-4 grid grid-cols-2 gap-2 lg:grid-cols-4">
            <Box label={v.wait.side === "long" ? "ناحیه خرید" : "ناحیه فروش"} value={`${p(v.wait.zone.low)} – ${p(v.wait.zone.high)}`} note={v.wait.zone.name} cls="text-amber-200" />
            <Box label="حد ضرر احتمالی" value={p(v.wait.stop)} note={fromEntry(v.wait, v.wait.stop)} cls="text-rose-300" />
            <Box label="حد سود احتمالی" value={p(v.wait.target)} note={`${fromEntry(v.wait, v.wait.target)} · ${v.wait.targetName}`} cls="text-emerald-300" />
            <Box label="سود به ضرر احتمالی" value={`1:${v.wait.rr.toFixed(1)}`} note="عدد دقیق بعد از کندل برگشتی" />
          </div>
        )}
        {(s || v.wait) && (
          <button type="button" onClick={onShowChart} className="mt-3 rounded-lg border border-white/15 px-3 py-2 text-xs font-semibold text-slate-200 hover:border-sky-500/40 hover:text-white">
            {s ? "نمایش روی چارت ۱۵ دقیقه ↓" : "نمایش ناحیه ورود روی چارت ۱۵ دقیقه ↓"}
          </button>
        )}
        {s && <PositionSize plan={s} />}

        <h3 className="mt-4 mb-2 text-xs font-bold text-slate-300">چرا؟</h3>
        <WhyList view={result} verdict={v} />

        {result.side && (
          <p className="mt-3 text-[11px] leading-6 text-slate-400">
            سابقه همین قانون روی خود {base} (حدود ۹ روز گذشته): <RecordText record={result.record} />
          </p>
        )}
        <p className="mt-1 text-[11px] leading-6 text-slate-500">در فیوچرز ممکن است کل پول معامله را از دست بدهی؛ همیشه حد ضرر بگذار.</p>
      </section>
      <BacktestBox backtest={backtest} />
    </>
  );
}

function WaitText({ wait: w, price, p }: { wait: WaitPlan; price: number; p: (x: number) => string }) {
  const long = w.side === "long";
  const away = distanceTo(w, price);
  return (
    <p className="mt-2 text-sm leading-7 text-slate-200">
      {w.reached ? (
        <>قیمت به ناحیه رسیده است. اگر یک کندل برگشتی {long ? "صعودی" : "نزولی"} ۱۵ دقیقه بسته شد، </>
      ) : (
        <>
          اگر قیمت به <b className="num text-white">{p(long ? w.zone.high : w.zone.low)}</b>
          {away > 0 && (
            <>
              {" "}
              (<span className="num">{away.toFixed(1)}%</span> {long ? "پایین‌تر" : "بالاتر"})
            </>
          )}{" "}
          رسید و یک کندل برگشتی {long ? "صعودی" : "نزولی"} ۱۵ دقیقه بسته شد،{" "}
        </>
      )}
      <b className={long ? "text-emerald-300" : "text-rose-300"}>{long ? "بخر (LONG)" : "بفروش (SHORT)"}</b>. قبل از آن وارد نشو.
    </p>
  );
}

function Box({ label, value, note, cls = "text-white" }: { label: string; value: string; note: string; cls?: string }) {
  return (
    <div className="min-w-0 rounded-xl bg-black/20 p-3">
      <p className="text-[11px] text-slate-400">{label}</p>
      <p className={`num mt-0.5 text-right text-base font-bold ${cls}`}>{value}</p>
      <p className="text-[11px] text-slate-500">{note}</p>
    </div>
  );
}

/** How much to trade so that a stopped trade costs at most the chosen part (≤ 1%) of the capital. */
function PositionSize({ plan: s }: { plan: Pick<FuturesSignal, "entry" | "stop"> }) {
  const { capital, risk } = useFuturesSettings();
  const [text, setText] = useState<string | null>(null);
  const distance = Math.abs(s.entry - s.stop) / s.entry;
  const lose = (capital * risk) / 100;
  const size = lose / (distance + 2 * (FEE + SLIPPAGE));
  // Liquidation comes at roughly 1 / leverage; the stop must be hit well before it.
  const leverage = Math.min(20, Math.max(1, Math.floor(0.5 / distance)));
  const usd = (x: number) => `$${x.toLocaleString("en-US", { maximumFractionDigits: x < 100 ? 2 : 0 })}`;
  return (
    <div className="mt-3 rounded-xl bg-black/20 p-3 text-xs leading-6 text-slate-300">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <label className="flex items-center gap-2">
          کل سرمایه (USDT)
          <input
            inputMode="decimal"
            value={text ?? (capital ? String(capital) : "")}
            onChange={(e) => {
              setText(e.target.value);
              const n = Number(e.target.value.replace(/[۰-۹]/g, (c) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(c))).replace(/[,٬]/g, ""));
              updateFutures({ capital: Number.isFinite(n) && n > 0 ? n : 0 });
            }}
            placeholder="1000"
            dir="ltr"
            className="num w-28 rounded-lg border border-white/10 bg-black/30 px-2 py-1.5 text-white outline-none focus:border-sky-500/50"
          />
        </label>
        <label className="flex items-center gap-2">
          ریسک
          <select value={risk} onChange={(e) => updateFutures({ risk: Number(e.target.value) })} className="rounded-lg border border-white/10 bg-slate-900 px-2 py-1.5 text-white">
            {[0.25, 0.5, 1].map((x) => (
              <option key={x} value={x}>
                {x}%
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="mt-2">
        {capital > 0 ? (
          <>
            حجم معامله حداکثر <b className="num text-white">{usd(size)}</b>؛ اگر حد ضرر بخورد حدود <b className="num text-rose-300">{usd(lose)}</b> از دست می‌دهی.{" "}
          </>
        ) : (
          "سرمایه‌ات را بنویس تا حجم مناسب معامله حساب شود (فقط در همین مرورگر می‌ماند). "
        )}
        اهرم بیشتر از <b className="num text-white">{leverage}x</b> نگذار تا قبل از حد ضرر لیکوئید نشوی.
      </p>
    </div>
  );
}
