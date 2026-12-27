const ACCENTS = {
  sky: { ring: "from-sky-500/30", text: "text-sky-300", bar: "bg-sky-400" },
  emerald: { ring: "from-emerald-500/30", text: "text-emerald-300", bar: "bg-emerald-400" },
  rose: { ring: "from-rose-500/30", text: "text-rose-300", bar: "bg-rose-400" },
  amber: { ring: "from-amber-500/30", text: "text-amber-300", bar: "bg-amber-400" },
} as const;

export function StatCard({
  label,
  value,
  total,
  accent,
  hint,
  progress,
}: {
  label: string;
  value: number;
  total?: number;
  accent: keyof typeof ACCENTS;
  hint?: string;
  progress?: number;
}) {
  const a = ACCENTS[accent];
  const ratio = progress ?? (total ? value / total : 0);
  return (
    <div className="glass relative overflow-hidden rounded-2xl p-3 sm:p-4">
      <div className={`pointer-events-none absolute -left-10 -top-10 h-32 w-32 rounded-full bg-gradient-to-br ${a.ring} to-transparent blur-2xl`} />
      <p className="text-xs font-medium text-slate-400">{label}</p>
      <div className="mt-1 flex sm:mt-2 items-baseline gap-2">
        <span className={`num text-2xl sm:text-3xl font-extrabold ${a.text}`}>{value}</span>
        {total !== undefined && total > 0 && <span className="num text-sm text-slate-500">/ {total}</span>}
      </div>
      <div className="mt-2 h-1.5 sm:mt-3 overflow-hidden rounded-full bg-white/5">
        <div className={`h-full rounded-full ${a.bar} transition-all duration-700`} style={{ width: `${Math.min(100, ratio * 100)}%` }} />
      </div>
      {hint && <p className="mt-2 text-[11px] text-slate-500">{hint}</p>}
    </div>
  );
}
