"use client";

import { useEffect, useState } from "react";
import { msUntilNextClose } from "@/lib/candles";
import type { Timeframe } from "@/lib/types";

function fmt(ms: number) {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => n.toString().padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
}

/** Time left until the forming candle closes (and the analysis refreshes). */
export function CandleCountdown({ timeframe }: { timeframe: Timeframe }) {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setLeft(msUntilNextClose(timeframe));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [timeframe]);
  return (
    <span className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs text-slate-400">
      <span className="hidden sm:inline">بسته‌شدن کندل و به‌روزرسانی تحلیل:</span>
      <span className="sm:hidden">بسته‌شدن کندل:</span> <span className="num font-semibold text-slate-200">{left === null ? "--:--" : fmt(left)}</span>
    </span>
  );
}
