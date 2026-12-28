"use client";

import { useState } from "react";
import type { FuturesSignals } from "@/hooks/useFuturesSignals";
import { formatPrice, formatTime } from "@/lib/format";
import { updateFutures, useFuturesSettings } from "@/lib/futures/settings";
import { FEE, SLIPPAGE } from "@/lib/futures/trade";
import { PATTERN_NAME, STRATEGY, type FuturesSignal, type Zone } from "@/lib/futures/types";
import { verdictOf } from "@/lib/futures/view";
import { TIMEFRAME_LABEL, type Timeframe } from "@/lib/types";
import { fromEntry, RecordText, SIDE_LOOK, Strength } from "./bits";
import { StrategyPicker } from "./StrategyPicker";
import { WhyList } from "./WhyList";

/** The chosen futures strategy on one coin: LONG / SHORT / NO TRADE with plan, reasons and size. */
export function FuturesPanel({
  data,
  symbol,
  base,
  price,
  tickSize,
  timeframe,
}: {
  data: FuturesSignals;
  symbol: string;
  base: string;
  price: number;
  tickSize: number;
  timeframe: Timeframe;
}) {
  const { strategy, patterns } = useFuturesSettings();
  const result = data.results[symbol];
  const v = verdictOf(result, patterns, price);
  if (!result?.ok || !v) {
    return (
      <>
        <StrategyPicker pool={data.pool} />
        <section className="glass rounded-2xl p-4 text-sm text-slate-400 sm:p-5">
          {result && !result.ok ? (
            <span className="text-amber-300">{result.error}</span>
          ) : data.error ? (
            <span className="text-rose-300">سیگنال آماده نشد: {data.error}</span>
          ) : (
            "در حال بررسی این ارز با استراتژی انتخاب‌شده…"
          )}
        </section>
      </>
    );
  }
  const s = v.signal;
  const look = s ? SIDE_LOOK[s.side] : null;
  const p = (x: number) => formatPrice(x, tickSize);
  const records = result.strategy === "mtf" ? [["این استراتژی", result.rule.record] as const] : patterns.map((id) => [PATTERN_NAME[id], result.rules[id].record] as const);

  return (
    <>
      <StrategyPicker pool={data.pool} />
      <section className={`rounded-2xl border p-4 sm:p-5 ${look?.box ?? "border-white/10 bg-white/[0.03]"}`} aria-label="سیگنال فیوچرز">
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <div className="min-w-0 flex-1 basis-64">
            <p className="text-[11px] text-slate-400">
              سیگنال فیوچرز {base} · {STRATEGY[strategy].short} · {strategy === "mtf" ? (s ? `ورود در ${TIMEFRAME_LABEL[s.timeframe]}` : "ورود در ۱ ساعته یا ۱۵ دقیقه") : `تایم‌فریم ${TIMEFRAME_LABEL[timeframe]}`}
            </p>
            <p className={`mt-1 text-3xl font-extrabold ${look?.text ?? "text-slate-300"}`}>
              {look ? (
                <>
                  {look.act} <span dir="ltr">({look.name})</span>
                </>
              ) : (
                <>
                  معامله نکن <span className="text-lg" dir="ltr">(NO TRADE)</span>
                </>
              )}
            </p>
            {s && (
              <p className="mt-2 text-sm leading-7 text-slate-200">
                به این دلیل: <b className="text-white">{s.title}</b>
                {v.agree.length > 1 && <> · هم‌جهت با {v.agree.filter((id) => result.strategy === "patterns" && result.rules[id].signal !== s).map((id) => PATTERN_NAME[id]).join(" و ")}</>}
              </p>
            )}
          </div>
          {s && (
            <div className="w-full rounded-xl bg-black/20 p-3 sm:w-56">
              <p className="text-[11px] text-slate-400">قدرت سیگنال از ۱۰۰</p>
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
            <Box label="حد سود" value={p(s.target)} note={fromEntry(s, s.target)} cls="text-emerald-300" />
            <Box label="سود به ضرر" value={`1:${s.rr.toFixed(1)}`} note={`کندل ${formatTime(s.time)}`} />
          </div>
        )}
        {s && <PositionSize signal={s} />}

        <h3 className="mt-4 mb-2 text-xs font-bold text-slate-300">چرا؟</h3>
        <WhyList result={result} verdict={v} enabled={patterns} />

        {result.strategy === "mtf" && (
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <Zones title="حمایت‌های معتبر" zones={result.view.supports} tick={tickSize} cls="text-emerald-300" />
            <Zones title="مقاومت‌های معتبر" zones={result.view.resistances} tick={tickSize} cls="text-rose-300" />
          </div>
        )}

        <details className="mt-3 text-[11px] leading-6 text-slate-400">
          <summary className="cursor-pointer py-1 text-slate-300">سابقه روی خود {base} (بک‌تست)</summary>
          <ul>
            {records.map(([name, r]) => (
              <li key={name}>
                <b className="text-slate-200">{name}:</b> <RecordText record={r} />
              </li>
            ))}
          </ul>
          <p>گذشته تضمین آینده نیست. در فیوچرز ممکن است کل پول معامله را از دست بدهی؛ همیشه حد ضرر بگذار.</p>
        </details>
      </section>
    </>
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

function Zones({ title, zones, tick, cls }: { title: string; zones: Zone[]; tick: number; cls: string }) {
  return (
    <div className="rounded-xl bg-black/20 p-3 text-xs leading-6">
      <p className="font-bold text-slate-300">{title}</p>
      {zones.length === 0 && <p className="text-slate-500">ناحیه معتبری پیدا نشد.</p>}
      <ul>
        {zones.map((z) => (
          <li key={`${z.timeframe}${z.low}`} className="flex flex-wrap justify-between gap-x-3">
            <span className={`num ${cls}`}>
              {formatPrice(z.low, tick)} – {formatPrice(z.high, tick)}
            </span>
            <span className="text-slate-500">
              {TIMEFRAME_LABEL[z.timeframe]} · امتیاز <span className="num text-slate-300">{z.score}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** How much to trade so that a stopped trade costs at most the chosen part (≤ 1%) of the capital. */
function PositionSize({ signal: s }: { signal: FuturesSignal }) {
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
