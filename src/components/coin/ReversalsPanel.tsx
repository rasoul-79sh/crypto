import { MAX_WAIT, PATTERN_LABEL, TARGET_ATR, type ReversalSignal, type ReversalStatus } from "@/lib/analysis/reversals";
import { formatPrice, formatTime } from "@/lib/format";

const STATUS: Record<ReversalStatus, { text: string; cls: string }> = {
  worked: { text: "بازار برگشت ✓", cls: "bg-sky-500/15 text-sky-300" },
  pending: { text: "منتظر تأیید", cls: "bg-amber-500/15 text-amber-300" },
  failed: { text: "ناموفق", cls: "bg-rose-500/15 text-rose-300" },
  expired: { text: "بی‌اثر", cls: "bg-slate-500/15 text-slate-300" },
};

/** The latest reversal candles, including the ones that did not work, with an honest hit count. */
export function ReversalsPanel({
  signals,
  side,
  tickSize,
  onSelect,
}: {
  signals: ReversalSignal[];
  side: "up" | "both";
  tickSize: number;
  /** Shows the candle on the chart. */
  onSelect: (s: ReversalSignal) => void;
}) {
  const recent = signals.slice(-6).reverse();
  const finished = signals.filter((s) => s.status !== "pending");
  const worked = finished.filter((s) => s.status === "worked").length;
  return (
    <div className="glass rounded-2xl p-4 sm:p-5">
      <h2 className="font-bold text-white">کندل‌های بازگشتی {side === "up" ? "صعودی" : "(صعودی و نزولی)"}</h2>
      <p className="mt-1 text-[11px] leading-5 text-slate-500">پین‌بار، اینگالفینگ و ستاره، فقط در انتهای یک حرکت واقعی. برای دیدن هر کندل روی نمودار، روی آن بزنید.</p>
      {recent.length === 0 ? (
        <p className="mt-3 text-xs text-slate-500">در کندل‌های این نمودار الگوی بازگشتی پیدا نشد.</p>
      ) : (
        <>
          <ul className="mt-3 space-y-2">
            {recent.map((s) => (
              <li key={`${s.direction}-${s.time}`}>
                <button
                  type="button"
                  onClick={() => onSelect(s)}
                  className="w-full rounded-xl border border-white/5 bg-black/20 p-3 text-right text-xs transition hover:border-sky-500/40"
                >
                  <span className="flex items-center justify-between gap-2">
                    <b className={s.direction === "up" ? "text-emerald-300" : "text-rose-300"}>
                      {s.direction === "up" ? "▲" : "▼"} {PATTERN_LABEL[s.pattern][s.direction]}
                    </b>
                    <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${STATUS[s.status].cls}`}>{STATUS[s.status].text}</span>
                  </span>
                  <span className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-slate-400">
                    <span>{formatTime(s.time)}</span>
                    <span>
                      {s.direction === "up" ? "کف" : "سقف"} <span className="num text-slate-200">{formatPrice(s.direction === "up" ? s.low : s.high, tickSize)}</span>
                    </span>
                  </span>
                  {(s.highVolume || s.rsiExtreme) && (
                    <span className="mt-1.5 flex flex-wrap gap-1 text-[10px] text-slate-300">
                      {s.highVolume && <span className="rounded bg-white/5 px-1.5 py-0.5">حجم بالاتر از معمول</span>}
                      {s.rsiExtreme && <span className="rounded bg-white/5 px-1.5 py-0.5">RSI در اشباع {s.direction === "up" ? "فروش" : "خرید"}</span>}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
          {finished.length > 0 && (
            <p className="mt-3 text-[11px] leading-5 text-slate-400">
              از <span className="num text-slate-200">{finished.length}</span> الگوی تمام‌شده در این نمودار، <span className="num text-slate-200">{worked}</span> مورد واقعاً به برگشت رسید.
            </p>
          )}
        </>
      )}
      <p className="mt-2 text-[11px] leading-5 text-slate-500">
        «برگشت» یعنی حرکت حداقل {TARGET_ATR} برابر ATR در {MAX_WAIT} کندل بعدی، قبل از بسته‌شدن کندلی آن‌طرف کف یا سقف الگو. الگو بعد از بسته‌شدن کندل شناسایی می‌شود و تضمین نیست.
      </p>
    </div>
  );
}
