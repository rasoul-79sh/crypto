import type { AnalysisResult, TrendLine } from "@/lib/analysis/types";
import { formatPrice, formatTime } from "@/lib/format";
import { TrendBadge } from "@/components/ui/TrendBadge";

const LABEL_FA: Record<string, string> = {
  HH: "سقف بالاتر",
  LH: "سقف پایین‌تر",
  EH: "سقف برابر",
  HL: "کف بالاتر",
  LL: "کف پایین‌تر",
  EL: "کف برابر",
};

/** `lines` = the lines drawn on the chart instead of the one of the analysis (futures). */
export function TrendPanel({
  analysis,
  tickSize,
  title = "استراتژی ۱: تشخیص روند",
  lines = null,
}: {
  analysis: AnalysisResult;
  tickSize: number;
  title?: string;
  lines?: TrendLine[] | null;
}) {
  const t = analysis.trend;
  const shown = lines ?? (t.trendLine ? [t.trendLine] : []);
  const recent = t.swings.filter((s) => s.label).slice(-6).reverse();
  return (
    <div className="glass rounded-2xl p-4 sm:p-5">
      <div className="flex items-center justify-between">
        <h2 className="font-bold text-white">{title}</h2>
        <TrendBadge direction={t.direction} />
      </div>
      <p className="mt-3 text-sm leading-7 text-slate-300">{t.reason}</p>

      <ul className="mt-3 space-y-1.5">
        {t.signals.map((sig) => (
          <li key={sig.id} className="rounded-lg border border-white/5 bg-black/20 p-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-slate-200">
                {sig.name}
                {sig.weight > 1 && <span className="num mr-1 text-[10px] font-normal text-slate-500">(وزن {sig.weight})</span>}
              </span>
              <span
                className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                  sig.vote > 0 ? "bg-emerald-500/15 text-emerald-300" : sig.vote < 0 ? "bg-rose-500/15 text-rose-300" : "bg-slate-500/15 text-slate-300"
                }`}
              >
                {sig.vote > 0 ? "صعودی" : sig.vote < 0 ? "نزولی" : "بی‌نظر"}
              </span>
            </div>
            <p className="mt-1 leading-6 text-slate-400">{sig.detail}</p>
          </li>
        ))}
      </ul>
      <p className="num mt-2 text-[11px] text-slate-500">
        امتیاز کل {t.score > 0 ? "+" : ""}
        {t.score} از ±{t.maxScore} · صعودی از +۳ · نزولی از −۳
      </p>

      {t.direction !== "neutral" && (
        <div className="mt-3">
          <div className="flex justify-between text-[11px] text-slate-500">
            <span>قدرت روند (موافقت روش‌ها)</span>
            <span className="num">{Math.round(t.strength * 100)}%</span>
          </div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/5">
            <div
              className={`h-full rounded-full ${t.direction === "up" ? "bg-emerald-400" : "bg-rose-400"}`}
              style={{ width: `${t.strength * 100}%` }}
            />
          </div>
        </div>
      )}

      <div className="mt-4 grid grid-cols-2 gap-2 text-xs">
        <Box label="آخرین Swing High" value={t.lastSwingHigh ? formatPrice(t.lastSwingHigh.price, tickSize) : "—"} />
        <Box label="آخرین Swing Low" value={t.lastSwingLow ? formatPrice(t.lastSwingLow.price, tickSize) : "—"} />
      </div>

      <div className="mt-4 rounded-xl border border-white/5 bg-black/20 p-3 text-xs">
        <p className="mb-2 font-semibold text-slate-300">خط روند</p>
        {shown.length > 0 ? (
          shown.map((line) => (
            <ul key={line.direction} className="space-y-1 text-slate-400 not-first-of-type:mt-3 not-first-of-type:border-t not-first-of-type:border-white/5 not-first-of-type:pt-3">
              <li>
                جهت: <b className={line.direction === "up" ? "text-emerald-400" : "text-rose-400"}>{line.direction === "up" ? "صعودی (اتصال کف‌ها)" : "نزولی (اتصال سقف‌ها)"}</b>
              </li>
              <li>
                نقطه اول: <span className="num text-slate-200">{formatPrice(line.from.price, tickSize)}</span> · {formatTime(line.from.time)}
              </li>
              <li>
                نقطه دوم: <span className="num text-slate-200">{formatPrice(line.to.price, tickSize)}</span> · {formatTime(line.to.time)}
              </li>
              <li>
                قیمت خط در کندل جاری: <span className="num text-slate-200">{formatPrice(line.extendedTo.price, tickSize)}</span>
              </li>
              <li>
                تعداد برخورد: <span className="num text-slate-200">{line.touches}</span>
                {!line.validated && <span className="mr-2 text-amber-400">({lines ? "با برخورد سوم تأیید می‌شود — خط‌چین" : "تأیید کامل با کندل‌ها نشد — خط‌چین"})</span>}
              </li>
            </ul>
          ))
        ) : (
          <p className="text-slate-500">
            {!lines && t.direction === "neutral" ? "در وضعیت خنثی خط روند رسم نمی‌شود." : "خط روند معتبری یافت نشد."}
          </p>
        )}
      </div>

      {recent.length > 0 && (
        <div className="mt-4">
          <p className="mb-2 text-xs font-semibold text-slate-300">آخرین نقاط ساختار</p>
          <ul className="space-y-1.5">
            {recent.map((s) => {
              const bull = s.label === "HH" || s.label === "HL";
              const bear = s.label === "LH" || s.label === "LL";
              return (
                <li key={`${s.type}-${s.index}`} className="flex items-center justify-between text-xs">
                  <span className="flex items-center gap-2">
                    <span
                      className={`num w-8 rounded px-1 py-0.5 text-center text-[10px] font-bold ${
                        bull ? "bg-emerald-500/15 text-emerald-300" : bear ? "bg-rose-500/15 text-rose-300" : "bg-slate-500/15 text-slate-300"
                      }`}
                    >
                      {s.label}
                    </span>
                    <span className="text-slate-400">{LABEL_FA[s.label!]}</span>
                  </span>
                  <span className="num text-slate-300">{formatPrice(s.price, tickSize)}</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <p className="mt-4 text-[11px] text-slate-500">
        روند براساس {t.windowCandles} کندل بسته‌شده اخیر · آخرین کندل: {formatTime(analysis.basedOnCandleTime)}
      </p>
    </div>
  );
}

function Box({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-white/5 bg-black/20 p-2.5">
      <p className="text-[10px] text-slate-500">{label}</p>
      <p className="num mt-0.5 font-semibold text-slate-200">{value}</p>
    </div>
  );
}
