import type { AnalysisResult, PriceZone } from "@/lib/analysis/types";
import { formatPrice } from "@/lib/format";

export function LevelsPanel({ analysis, tickSize, price }: { analysis: AnalysisResult; tickSize: number; price: number }) {
  const { supports, resistances } = analysis.levels;
  return (
    <div className="glass rounded-2xl p-5">
      <h2 className="font-bold text-white">استراتژی ۲: حمایت و مقاومت</h2>
      <p className="mt-1 text-[11px] text-slate-500">نواحی از Swingها، برخوردهای قبلی و ادغام سطوح نزدیک ساخته شده‌اند.</p>

      <h3 className="mt-4 mb-2 text-xs font-semibold text-rose-300">نواحی مقاومت</h3>
      <ZoneList zones={[...resistances].reverse()} prefix="R" tickSize={tickSize} total={resistances.length} />

      <div className="my-3 flex items-center gap-2 text-[11px] text-slate-400">
        <span className="h-px flex-1 bg-white/10" />
        قیمت فعلی <span className="num font-semibold text-white">{formatPrice(price, tickSize)}</span>
        <span className="h-px flex-1 bg-white/10" />
      </div>

      <h3 className="mb-2 text-xs font-semibold text-emerald-300">نواحی حمایت</h3>
      <ZoneList zones={supports} prefix="S" tickSize={tickSize} total={supports.length} />
    </div>
  );
}

function ZoneList({ zones, prefix, tickSize, total }: { zones: PriceZone[]; prefix: string; tickSize: number; total: number }) {
  if (zones.length === 0) return <p className="text-xs text-slate-500">ناحیه معتبری در این سمت یافت نشد.</p>;
  const maxStrength = Math.max(...zones.map((z) => z.strength));
  return (
    <ul className="space-y-2">
      {zones.map((z, i) => {
        const idx = prefix === "R" ? total - i : i + 1;
        const isRes = z.kind === "resistance";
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
                {z.swingCount} سوئینگ · {z.touches} برخورد مجدد
              </span>
              <span className="num">{z.distancePercent.toFixed(2)}% فاصله</span>
            </div>
            <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/5">
              <div className={`h-full ${isRes ? "bg-rose-400" : "bg-emerald-400"}`} style={{ width: `${(z.strength / maxStrength) * 100}%` }} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
