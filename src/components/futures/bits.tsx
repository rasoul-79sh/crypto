import type { Verdict } from "@/lib/futures/view";
import type { FuturesSignal, Side, TradeRecord } from "@/lib/futures/types";

export const SIDE_LOOK: Record<Side, { act: string; name: string; text: string; box: string }> = {
  long: { act: "بخر", name: "LONG", text: "text-emerald-300", box: "border-emerald-500/40 bg-emerald-500/10" },
  short: { act: "بفروش", name: "SHORT", text: "text-rose-300", box: "border-rose-500/40 bg-rose-500/10" },
};

export function ActionBadge({ verdict: v }: { verdict: Verdict }) {
  const base = "inline-block rounded-lg px-2.5 py-1 text-xs font-bold whitespace-nowrap ring-1";
  if (v.action === "no") return <span className={`${base} bg-white/5 text-slate-400 ring-white/10`}>✕ وارد نشو</span>;
  if (v.action === "wait") return <span className={`${base} bg-amber-500/10 text-amber-300 ring-amber-500/30`}>صبر کن</span>;
  const long = v.signal!.side === "long";
  return <span className={`${base} ${long ? "bg-emerald-500/20 text-emerald-300 ring-emerald-500/40" : "bg-rose-500/20 text-rose-300 ring-rose-500/40"}`}>{long ? "✓ بخر" : "✓ بفروش"}</span>;
}

export function Strength({ value }: { value: number }) {
  return (
    <span className="inline-flex items-center gap-2" title="چند عامل تأییدکننده وجود دارد؛ این عدد درصد برد نیست">
      <span className="num font-bold text-white">{value}</span>
      <span className="h-1.5 w-12 overflow-hidden rounded-full bg-white/10" dir="ltr">
        <span className={`block h-full rounded-full ${value >= 65 ? "bg-emerald-400" : value >= 45 ? "bg-amber-400" : "bg-slate-400"}`} style={{ width: `${value}%` }} />
      </span>
    </span>
  );
}

export const fromEntry = (s: Pick<FuturesSignal, "entry">, price: number) => `${price >= s.entry ? "+" : ""}${((price / s.entry - 1) * 100).toFixed(1)}%`;

/** Past results in plain words; a losing rule is said to be losing. */
export function RecordText({ record }: { record: TradeRecord | undefined }) {
  if (!record || record.trades === 0) return <span>معامله‌ای در گذشته نداشته است</span>;
  const avg = record.sumR / record.trades;
  return (
    <span>
      <span className="num text-slate-200">{record.trades}</span> معامله، <span className="num text-slate-200">{Math.round((record.wins / record.trades) * 100)}%</span> سودده، میانگین{" "}
      <b className={`num ${avg > 0 ? "text-emerald-300" : "text-rose-300"}`}>
        {avg >= 0 ? "+" : ""}
        {avg.toFixed(2)}
      </b>{" "}
      برابر ریسک
      {record.trades < 20 && <span className="text-amber-300"> (نمونه کم است)</span>}
    </span>
  );
}
