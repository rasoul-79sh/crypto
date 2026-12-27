"use client";

import { TIMEFRAMES, TIMEFRAME_LABEL, type Timeframe } from "@/lib/types";

export function TimeframeSelector({ value, onChange }: { value: Timeframe; onChange: (tf: Timeframe) => void }) {
  return (
    <div className="flex w-full rounded-xl sm:inline-flex sm:w-auto border border-white/10 bg-white/[0.03] p-1">
      {TIMEFRAMES.map((tf) => (
        <button
          key={tf}
          onClick={() => onChange(tf)}
          className={`flex-1 whitespace-nowrap rounded-lg px-2 py-2 text-xs font-semibold transition sm:flex-none sm:px-3 sm:py-1.5 sm:text-sm ${
            value === tf ? "bg-white/15 text-white shadow" : "text-slate-400 hover:text-white"
          }`}
        >
          {TIMEFRAME_LABEL[tf]}
        </button>
      ))}
    </div>
  );
}
