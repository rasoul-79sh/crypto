import type { FuturesView } from "@/lib/futures/types";
import type { Verdict } from "@/lib/futures/view";

/** Every condition with its result, so it is clear what is met and what is missing. */
export function WhyList({ view, verdict }: { view: Pick<FuturesView, "checks">; verdict: Verdict }) {
  return (
    <div className="space-y-2 text-xs leading-6">
      {verdict.note && <p className="text-amber-200">{verdict.note}</p>}
      {verdict.signal && (
        <ul className="space-y-1 text-slate-300">
          {verdict.signal.reasons.map((r) => (
            <li key={r}>• {r}</li>
          ))}
        </ul>
      )}
      <ul className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
        {view.checks.map((c) => (
          <li key={c.label} className="flex gap-2">
            <span className={`w-3 shrink-0 text-center font-bold ${c.ok ? "text-emerald-400" : c.ok === false ? "text-rose-400" : "text-slate-500"}`}>{c.ok ? "✓" : c.ok === false ? "✕" : "–"}</span>
            <span className="text-slate-400">
              <b className="text-slate-200">{c.label}:</b> {c.detail}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
