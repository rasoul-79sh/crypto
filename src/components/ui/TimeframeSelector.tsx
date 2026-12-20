"use client";

import { TIMEFRAMES, TIMEFRAME_LABEL, type Timeframe } from "@/lib/types";

export function TimeframeSelector({ value, onChange }: { value: Timeframe; onChange: (tf: Timeframe) => void }) {
  return (
    <div className="inline-flex rounded-xl border border-white/10 bg-white/[0.03] p-1">
      {TIMEFRAMES.map((tf) => (
        <button
          key={tf}
          onClick={() => onChange(tf)}
          className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition sm:text-sm ${
            value === tf ? "bg-white/15 text-white shadow" : "text-slate-400 hover:text-white"
          }`}
        >
          {TIMEFRAME_LABEL[tf]}
        </button>
      ))}
    </div>
  );
}
