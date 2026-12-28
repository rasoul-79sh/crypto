import { PATTERN_IDS, PATTERN_NAME, type FuturesResult, type PatternId } from "@/lib/futures/types";
import type { Verdict } from "@/lib/futures/view";
import { SideBadge } from "./bits";

/** Every condition behind the signal, or the exact one that failed. */
export function WhyList({ result, verdict, enabled }: { result: Extract<FuturesResult, { ok: true }>; verdict: Verdict; enabled: readonly PatternId[] }) {
  const s = verdict.planned;
  return (
    <div className="space-y-2 text-xs leading-6">
      {verdict.note && <p className="text-amber-200">{verdict.note}</p>}
      {s && (
        <ul className="space-y-1 text-slate-300">
          {s.reasons.map((r) => (
            <li key={r}>• {r}</li>
          ))}
        </ul>
      )}
      {result.strategy === "mtf" ? (
        <ul className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
          {result.view.checks.map((c) => (
            <li key={c.label} className="flex gap-2">
              <span className={`w-3 shrink-0 text-center font-bold ${c.ok ? "text-emerald-400" : c.ok === false ? "text-rose-400" : "text-slate-500"}`}>{c.ok ? "✓" : c.ok === false ? "✕" : "–"}</span>
              <span className="text-slate-400">
                <b className="text-slate-200">{c.label}:</b> {c.detail}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <ul className="space-y-1.5">
          {PATTERN_IDS.filter((id) => enabled.includes(id)).map((id) => {
            const r = result.rules[id];
            return (
              <li key={id} className="flex flex-wrap items-center gap-x-2 text-slate-400">
                <b className="text-slate-200">{PATTERN_NAME[id]}:</b>
                {r.signal ? (
                  <>
                    <SideBadge side={r.signal.side} /> {r.signal.title}
                  </>
                ) : (
                  r.note
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
