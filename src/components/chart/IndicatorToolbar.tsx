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
  reversalsText,
}: {
  settings: IndicatorSettings;
  rsiText: string;
  emaText: string;
  levelsText: string;
  reversalsText: string;
}) {
  const [open, setOpen] = useState<"rsi" | "levels" | "reversals" | null>(null);
  const toggleOpen = (id: "rsi" | "levels" | "reversals") => setOpen((o) => (o === id ? null : id));

  return (
    <div className="border-b border-white/5 px-3 py-2.5 text-xs sm:px-4">
      <div className="-mx-3 flex items-center gap-2 overflow-x-auto px-3 whitespace-nowrap [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
        <span className="ml-1 hidden text-[11px] text-slate-500 sm:inline">اندیکاتورها:</span>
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
        <Chip
          name="کندل بازگشتی"
          value={reversalsText}
          dot="bg-sky-400"
          on={settings.reversals.visible}
          onToggle={() => updateIndicator("reversals", { visible: !settings.reversals.visible })}
          settingsOpen={open === "reversals"}
          onSettings={() => toggleOpen("reversals")}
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

      {open === "reversals" && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-black/20 p-3 text-slate-300">
          <span>نمایش:</span>
          <div className="inline-flex rounded-lg border border-white/10 p-0.5">
            {([["up", "فقط صعودی"], ["both", "صعودی و نزولی"]] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={settings.reversals.side === id}
                onClick={() => updateIndicator("reversals", { side: id })}
                className={`rounded-md px-2.5 py-1.5 font-semibold transition ${
                  settings.reversals.side === id ? "bg-white/15 text-white" : "text-slate-400 hover:text-white"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <span className="text-[11px] leading-5 text-slate-500">آبی = صعودی · صورتی = نزولی · زرد = هنوز تأیید نشده. الگوهای ناموفق روی نمودار نمی‌آیند و در پنل کناری فهرست می‌شوند.</span>
        </div>
      )}

      {open === "levels" && (
        <div className="mt-2.5 flex flex-wrap items-center gap-x-5 gap-y-3 rounded-xl border border-white/10 bg-black/20 p-3 text-slate-300">
          <div className="flex flex-wrap items-center gap-2">
            <span>حساسیت:</span>
            <div className="flex flex-wrap rounded-lg border border-white/10 p-0.5">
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
    <span className={`inline-flex shrink-0 items-center rounded-lg border transition ${on ? "border-white/15 bg-white/10" : "border-white/10 bg-transparent"}`}>
      <button
        type="button"
        onClick={onToggle}
        aria-pressed={on}
        title={on ? `مخفی کردن ${name}` : `نمایش ${name}`}
        className={`flex items-center gap-2 px-2.5 py-2 font-semibold sm:py-1.5 ${on ? "text-white" : "text-slate-500 hover:text-slate-300"}`}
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
          className={`border-r border-white/10 px-3 py-2 sm:px-2 sm:py-1.5 ${settingsOpen ? "text-white" : "text-slate-500 hover:text-white"}`}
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
        className="num w-16 rounded-lg text-base sm:text-xs border border-white/10 bg-black/30 px-2 py-1 text-center text-white outline-none focus:border-sky-500/50"
      />
      <span className="text-[11px] text-slate-500">
        ({min} تا {max})
      </span>
    </label>
  );
}
