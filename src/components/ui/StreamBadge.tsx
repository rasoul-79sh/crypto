"use client";

import { useStreamStatus } from "@/hooks/useStreamStatus";

const MAP = {
  idle: { text: "WebSocket آماده", dot: "bg-slate-500" },
  connecting: { text: "در حال اتصال زنده…", dot: "bg-amber-400 animate-pulse" },
  open: { text: "اتصال زنده برقرار", dot: "bg-emerald-400" },
  reconnecting: { text: "اتصال مجدد…", dot: "bg-amber-400 animate-pulse" },
  closed: { text: "اتصال زنده قطع", dot: "bg-rose-500" },
} as const;

export function StreamBadge() {
  const status = useStreamStatus();
  const s = MAP[status];
  return (
    <span
      title={s.text}
      aria-label={s.text}
      className="inline-flex shrink-0 items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] p-2 text-xs text-slate-300 lg:px-3 lg:py-1"
    >
      <span className={`relative h-2 w-2 rounded-full ${s.dot}`}>
        {status === "open" && <span className="absolute inset-0 animate-ping rounded-full bg-emerald-400/60" />}
      </span>
      <span className="hidden lg:inline">{s.text}</span>
    </span>
  );
}
