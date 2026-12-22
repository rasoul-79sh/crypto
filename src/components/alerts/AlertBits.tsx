"use client";

import { STAGE_LABEL, type Proximity, type ProximityStage } from "@/lib/alerts-core";

/* ---------- proximity (5 stages) ---------- */

/** Colours from far (calm) to very near (red light). */
export const STAGE_STYLE: Record<ProximityStage, { light: string; text: string; border: string }> = {
  1: { light: "bg-slate-400", text: "text-slate-400", border: "border-white/5" },
  2: { light: "bg-cyan-400", text: "text-cyan-300", border: "border-cyan-400/20" },
  3: { light: "bg-amber-300", text: "text-amber-200", border: "border-amber-300/30" },
  4: { light: "bg-orange-500", text: "text-orange-300", border: "border-orange-500/40" },
  5: { light: "bg-red-500", text: "text-red-300", border: "border-red-500/70" },
};

/** Five lights; as many light up as the stage, the last one is a pulsing red light. */
export function ProximityMeter({ proximity, compact = false }: { proximity: Proximity | null; compact?: boolean }) {
  if (!proximity) return <span className="text-[11px] text-slate-500">در انتظار قیمت…</span>;
  const { stage } = proximity;
  const s = STAGE_STYLE[stage];
  return (
    <span className="inline-flex items-center gap-2" title={`مرحله ${stage} از ۵ — ${STAGE_LABEL[stage]}`}>
      <span className="flex items-center gap-1" dir="ltr">
        {([1, 2, 3, 4, 5] as const).map((i) => (
          <span
            key={i}
            className={`rounded-full transition ${compact ? "h-2 w-2" : "h-3 w-3"} ${
              i <= stage ? STAGE_STYLE[i].light : "bg-white/10"
            } ${i === 5 && stage === 5 ? "light-pulse" : ""}`}
          />
        ))}
      </span>
      {!compact && <span className={`text-xs font-bold ${s.text}`}>{STAGE_LABEL[stage]}</span>}
    </span>
  );
}
