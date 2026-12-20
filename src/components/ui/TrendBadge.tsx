import type { TrendDirection } from "@/lib/analysis/types";

const STYLE: Record<TrendDirection, { label: string; cls: string; icon: string }> = {
  up: { label: "صعودی", cls: "bg-emerald-500/12 text-emerald-300 ring-emerald-500/30", icon: "M5 15l7-7 7 7" },
  down: { label: "نزولی", cls: "bg-rose-500/12 text-rose-300 ring-rose-500/30", icon: "M19 9l-7 7-7-7" },
  neutral: { label: "خنثی", cls: "bg-amber-500/12 text-amber-300 ring-amber-500/30", icon: "M5 12h14" },
};

export function TrendBadge({ direction, size = "sm" }: { direction: TrendDirection; size?: "sm" | "lg" }) {
  const s = STYLE[direction];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full font-semibold ring-1 ${s.cls} ${
        size === "lg" ? "px-4 py-1.5 text-base" : "px-2.5 py-0.5 text-xs"
      }`}
    >
      <svg viewBox="0 0 24 24" className={size === "lg" ? "h-4 w-4" : "h-3 w-3"} fill="none" stroke="currentColor" strokeWidth="3">
        <path d={s.icon} strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {s.label}
    </span>
  );
}
