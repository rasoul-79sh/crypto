"use client";

import { useState } from "react";
import type { SrSensitivity } from "@/lib/analysis/types";
import { LEVELS_PER_SIDE, RSI_PERIOD, updateIndicator, type IndicatorSettings } from "@/lib/indicator-settings";

const SENSITIVITIES: [SrSensitivity, string][] = [
  ["low", "کم (فقط قوی‌ترین‌ها)"],
  ["medium", "متوسط"],
  ["high", "زیاد (سطوح بیشتر)"],
];

/** Switches and settings of the chart indicators, shown above the chart. */
export function IndicatorToolbar({
  settings,
  rsiText,
  emaText,
  levelsText,
}: {
  settings: IndicatorSettings;
  rsiText: string;
  emaText: string;
  levelsText: string;
}) {
  const [open, setOpen] = useState<"rsi" | "levels" | null>(null);
  const toggleOpen = (id: "rsi" | "levels") => setOpen((o) => (o === id ? null : id));

  return (
    <div className="border-b border-white/5 px-4 py-2.5 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span className="ml-1 text-[11px] text-slate-500">اندیکاتورها:</span>
        <Chip
          name={`RSI ${settings.rsi.period}`}
          value={rsiText}
          dot="bg-violet-400"
          on={settings.rsi.visible}
          onToggle={() => updateIndicator("rsi", { visible: !settings.rsi.visible })}
          settingsOpen={open === "rsi"}
          onSettings={() => toggleOpen("rsi")}
        />
        <Chip
          name="EMA 200"
          value={emaText}
          dot="bg-amber-400"
          on={settings.ema200.visible}
          onToggle={() => updateIndicator("ema200", { visible: !settings.ema200.visible })}
        />
        <Chip
          name="Support & Resistance"
          value={levelsText}
          dot="bg-gradient-to-l from-emerald-400 to-rose-400"
          on={settings.levels.visible}
          onToggle={() => updateIndicator("levels", { visible: !settings.levels.visible })}
          settingsOpen={open === "levels"}
          onSettings={() => toggleOpen("levels")}
        />
      </div>

      {open === "rsi" && (
        <div className="mt-2.5 flex flex-wrap items-center gap-3 rounded-xl border border-white/10 bg-black/20 p-3 text-slate-300">
          <NumberField
            key={settings.rsi.period}
            label="دوره RSI (Period)"
            value={settings.rsi.period}
            min={RSI_PERIOD.min}
            max={RSI_PERIOD.max}
            onCommit={(period) => updateIndicator("rsi", { period })}
          />
          <button
            type="button"
            onClick={() => updateIndicator("rsi", { period: RSI_PERIOD.default })}
            className="rounded-lg px-2 py-1 text-slate-400 hover:bg-white/5 hover:text-white"
          >
            پیش‌فرض ({RSI_PERIOD.default})
          </button>
          <span className="text-[11px] text-slate-500">ستون RSI جدول اصلی همیشه با دوره ۱۴ است.</span>
        </div>
      )}

      {open === "levels" && (
        <div className="mt-2.5 flex flex-wrap items-center gap-x-5 gap-y-3 rounded-xl border border-white/10 bg-black/20 p-3 text-slate-300">
          <div className="flex flex-wrap items-center gap-2">
            <span>حساسیت:</span>
            <div className="inline-flex rounded-lg border border-white/10 p-0.5">
              {SENSITIVITIES.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={settings.levels.sensitivity === id}
                  onClick={() => updateIndicator("levels", { sensitivity: id })}
                  className={`rounded-md px-2.5 py-1 font-semibold transition ${
                    settings.levels.sensitivity === id ? "bg-white/15 text-white" : "text-slate-400 hover:text-white"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <NumberField
            key={settings.levels.maxPerSide}
            label="حداکثر سطح در هر سمت"
            value={settings.levels.maxPerSide}
            min={LEVELS_PER_SIDE.min}
            max={LEVELS_PER_SIDE.max}
            onCommit={(maxPerSide) => updateIndicator("levels", { maxPerSide })}
          />
        </div>
      )}
    </div>
  );
}

function Chip({
  name,
  value,
  dot,
  on,
  onToggle,
  settingsOpen,
  onSettings,
}: {
  name: string;
  value: string;
  dot: string;
  on: boolean;
  onToggle: () => void;
  settingsOpen?: boolean;
  onSettings?: () => void;
}) {
  return (
    <span className={`inline-flex items-center rounded-lg border transition ${on ? "border-white/15 bg-white/10" : "border-white/10 bg-transparent"}`}>
      <button
        type="button"
        onClick={onToggle}
        aria-pressed={on}
        title={on ? `مخفی کردن ${name}` : `نمایش ${name}`}
        className={`flex items-center gap-2 px-2.5 py-1.5 font-semibold ${on ? "text-white" : "text-slate-500 hover:text-slate-300"}`}
      >
        <span className={`h-2 w-2 rounded-full ${dot} ${on ? "" : "opacity-30"}`} />
        <span dir="ltr">{name}</span>
        <span className={`num font-normal ${on ? "text-slate-300" : "text-slate-600"}`}>{value}</span>
      </button>
      {onSettings && (
        <button
          type="button"
          onClick={onSettings}
          aria-expanded={settingsOpen}
          aria-label={`تنظیمات ${name}`}
          title={`تنظیمات ${name}`}
          className={`border-r border-white/10 px-2 py-1.5 ${settingsOpen ? "text-white" : "text-slate-500 hover:text-white"}`}
        >
          ⚙
        </button>
      )}
    </span>
  );
}

/** Applies the number on Enter or when leaving the field; anything out of range is undone. */
function NumberField({
  label,
  value,
  min,
  max,
  onCommit,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onCommit: (n: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  const commit = () => {
    const n = Number(draft);
    if (draft.trim() !== "" && Number.isInteger(n) && n >= min && n <= max) {
      if (n !== value) onCommit(n);
    } else {
      setDraft(String(value));
    }
  };
  return (
    <label className="flex items-center gap-2">
      {label}
      <input
        type="number"
        min={min}
        max={max}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && commit()}
        className="num w-16 rounded-lg border border-white/10 bg-black/30 px-2 py-1 text-center text-white outline-none focus:border-sky-500/50"
      />
      <span className="text-[11px] text-slate-500">
        ({min} تا {max})
      </span>
    </label>
  );
}
