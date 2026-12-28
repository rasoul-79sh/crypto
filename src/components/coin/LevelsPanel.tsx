import type { ReactNode } from "react";
import type { AnalysisResult, PriceZone } from "@/lib/analysis/types";
import { formatPrice } from "@/lib/format";

export function LevelsPanel({ analysis, tickSize, price, title = "استراتژی ۲: حمایت و مقاومت" }: { analysis: AnalysisResult; tickSize: number; price: number; title?: string }) {
  const { supports, resistances } = analysis.levels;
  return (
    <div className="glass rounded-2xl p-4 sm:p-5">
      <h2 className="font-bold text-white">{title}</h2>
      <p className="mt-1 text-[11px] text-slate-500">امتیاز ۰ تا ۱۰۰ از هفت معیار؛ برای دیدن جزئیات روی هر سطح بزنید.</p>

      <h3 className="mt-4 mb-2 text-xs font-semibold text-rose-300">نواحی مقاومت</h3>
      <ZoneList zones={[...resistances].reverse()} prefix="R" tickSize={tickSize} total={resistances.length} price={price} />

      <div className="my-3 flex items-center gap-2 text-[11px] text-slate-400">
        <span className="h-px flex-1 bg-white/10" />
        قیمت فعلی <span className="num font-semibold text-white">{formatPrice(price, tickSize)}</span>
        <span className="h-px flex-1 bg-white/10" />
      </div>

      <h3 className="mb-2 text-xs font-semibold text-emerald-300">نواحی حمایت</h3>
      <ZoneList zones={supports} prefix="S" tickSize={tickSize} total={supports.length} price={price} />
    </div>
  );
}

function ZoneList({ zones, prefix, tickSize, total, price }: { zones: PriceZone[]; prefix: string; tickSize: number; total: number; price: number }) {
  if (zones.length === 0) return <p className="text-xs text-slate-500">ناحیه معتبری در این سمت یافت نشد.</p>;
  return (
    <ul className="space-y-2">
      {zones.map((z, i) => {
        const idx = prefix === "R" ? total - i : i + 1;
        const isRes = z.kind === "resistance";
        const inside = price >= z.low && price <= z.high;
        const crossed = isRes ? price > z.high : price < z.low;
        return (
          <li key={z.id} className={`rounded-xl border p-3 text-xs ${isRes ? "border-rose-500/20 bg-rose-500/[0.06]" : "border-emerald-500/20 bg-emerald-500/[0.06]"}`}>
            <div className="flex items-center justify-between">
              <span className={`font-bold ${isRes ? "text-rose-300" : "text-emerald-300"}`}>
                {prefix}
                {idx}
              </span>
              <span className="num text-slate-200">
                {formatPrice(z.low, tickSize)} – {formatPrice(z.high, tickSize)}
              </span>
            </div>
            <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
              <span>
                {z.touches} برخورد معتبر{z.breaks > 0 && ` · ${z.breaks} بار شکسته`}
              </span>
              <span className="num">{z.distancePercent.toFixed(2)}% فاصله</span>
            </div>
            <div className="mt-1.5 flex flex-wrap gap-1 text-[10px]">
              <Tag>{z.timeframes.join(" + ")}</Tag>
              {inside && <Tag cls="bg-amber-500/15 text-amber-300">قیمت داخل ناحیه است</Tag>}
              {crossed && <Tag cls="bg-amber-500/15 text-amber-300">قیمت از ناحیه رد شده؛ منتظر بسته‌شدن کندل</Tag>}
              {z.flipped && <Tag cls="bg-sky-500/15 text-sky-300">{isRes ? "تغییر نقش: حمایت ← مقاومت" : "تغییر نقش: مقاومت ← حمایت"}</Tag>}
              {z.pivotLabel && <Tag>Pivot {z.pivotLabel}</Tag>}
            </div>
            <details className="mt-2">
              <summary className="flex cursor-pointer list-none items-center gap-2" title="جزئیات امتیاز">
                <span className="h-1 flex-1 overflow-hidden rounded-full bg-white/5">
                  <span className={`block h-full ${isRes ? "bg-rose-400" : "bg-emerald-400"}`} style={{ width: `${z.strength}%` }} />
                </span>
                <span className="num font-bold text-white">{z.strength}</span>
                <span className="text-slate-500">▾</span>
              </summary>
              <ul className="mt-2 space-y-1 text-[11px] text-slate-400">
                {z.scoreParts.map((p) => (
                  <li key={p.id} className="flex justify-between">
                    <span>{p.name}</span>
                    <span className="num">
                      {p.points} / {p.max}
                    </span>
                  </li>
                ))}
                <li className="border-t border-white/5 pt-1 text-slate-500">
                  میانگین واکنش <span className="num">{z.avgReactionAtr}</span> برابر ATR
                  {z.relativeVolume !== null && (
                    <>
                      {" "}
                      · حجم <span className="num">{z.relativeVolume}</span> برابر معمول
                    </>
                  )}
                </li>
              </ul>
            </details>
          </li>
        );
      })}
    </ul>
  );
}

function Tag({ children, cls = "bg-white/5 text-slate-300" }: { children: ReactNode; cls?: string }) {
  return <span className={`rounded px-1.5 py-0.5 ${cls}`}>{children}</span>;
}
