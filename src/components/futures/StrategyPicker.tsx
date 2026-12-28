"use client";

import { updateFutures, useFuturesSettings } from "@/lib/futures/settings";
import { PATTERN_IDS, PATTERN_NAME, STRATEGY, STRATEGY_IDS, type TradeRecord } from "@/lib/futures/types";
import { RecordText } from "./bits";

/** One strategy at a time; the patterns of strategy 1 can be switched separately. */
export function StrategyPicker({ pool }: { pool: Record<string, TradeRecord> | null }) {
  const { strategy, patterns } = useFuturesSettings();
  const shown = strategy === "mtf" ? [["mtf", "این استراتژی"] as const] : patterns.map((id) => [id, PATTERN_NAME[id]] as const);
  return (
    <section className="glass rounded-2xl p-3 sm:p-4" aria-label="انتخاب استراتژی فیوچرز">
      <div className="grid gap-2 md:grid-cols-2" role="radiogroup" aria-label="استراتژی">
        {STRATEGY_IDS.map((id) => {
          const on = id === strategy;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => updateFutures({ strategy: id })}
              className={`flex items-start gap-3 rounded-xl border p-3 text-right transition ${on ? "border-violet-400/60 bg-violet-500/15" : "border-white/10 bg-white/[0.02] hover:bg-white/5"}`}
            >
              <span className={`mt-1 grid h-4 w-4 shrink-0 place-items-center rounded-full border ${on ? "border-violet-300" : "border-slate-500"}`}>{on && <span className="h-2 w-2 rounded-full bg-violet-300" />}</span>
              <span className="min-w-0">
                <span className={`block text-sm font-bold ${on ? "text-white" : "text-slate-300"}`}>{STRATEGY[id].title}</span>
                <span className="mt-0.5 block text-xs leading-6 text-slate-400">{STRATEGY[id].about}</span>
              </span>
            </button>
          );
        })}
      </div>
      {strategy === "patterns" && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
          <span className="text-slate-400">کدام الگوها خبر بدهند؟</span>
          {PATTERN_IDS.map((id) => {
            const on = patterns.includes(id);
            return (
              <button
                key={id}
                type="button"
                aria-pressed={on}
                onClick={() => updateFutures({ patterns: PATTERN_IDS.filter((p) => (p === id ? !on : patterns.includes(p))) })}
                className={`rounded-lg border px-3 py-2 font-semibold transition sm:py-1.5 ${on ? "border-violet-400/50 bg-violet-500/15 text-violet-200" : "border-white/10 text-slate-500 hover:text-slate-300"}`}
              >
                {on ? "✓ " : ""}
                {PATTERN_NAME[id]}
              </button>
            );
          })}
        </div>
      )}
      <details className="mt-3 text-[11px] leading-6 text-slate-400">
        <summary className="cursor-pointer py-1 text-slate-300">سابقه روی ۸ ارز بزرگ (بک‌تست)</summary>
        {pool ? (
          <ul>
            {shown.map(([id, name]) => (
              <li key={id}>
                <b className="text-slate-200">{name}:</b> <RecordText record={pool[id]} />
              </li>
            ))}
          </ul>
        ) : (
          <p>در حال محاسبه از کندل‌های گذشته Toobit…</p>
        )}
        <p>
          همین قانون‌ها روی حداکثر ۱۰۰۰ کندل گذشته، بدون دیدن آینده. فرض‌ها: کارمزد ۰٫۰۶٪ و لغزش قیمت (Slippage) ۰٫۰۵٪ در هر طرف؛ هزینه Funding حساب نشده است. میانگین منفی یعنی این روش در این مدت ضررده بوده است.
        </p>
      </details>
    </section>
  );
}
