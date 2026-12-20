"use client";

import Link from "next/link";
import { memo, useEffect, useRef, useState } from "react";
import { formatCompact, formatPercent, formatPrice } from "@/lib/format";
import type { ScanItem } from "@/lib/scan-types";
import type { MarketSummary, MarketType, Timeframe } from "@/lib/types";
import { TrendBadge } from "@/components/ui/TrendBadge";

export interface CoinRow extends MarketSummary {
  livePrice: number;
  liveChange: number;
  liveQuoteVolume: number;
  isLive: boolean;
  scan: ScanItem | undefined;
}

export function CoinTable({ rows, market, timeframe }: { rows: CoinRow[]; market: MarketType; timeframe: Timeframe }) {
  if (rows.length === 0) {
    return <p className="p-10 text-center text-sm text-slate-500">ارزی با این مشخصات پیدا نشد.</p>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[860px] text-sm">
        <thead>
          <tr className="text-right text-xs text-slate-500">
            <th className="px-4 py-3 font-medium">#</th>
            <th className="px-4 py-3 font-medium">ارز</th>
            <th className="px-4 py-3 font-medium">قیمت لحظه‌ای</th>
            <th className="px-4 py-3 font-medium">تغییر ۲۴h</th>
            <th className="px-4 py-3 font-medium">حجم ۲۴h (USDT)</th>
            <th className="px-4 py-3 font-medium">روند</th>
            <th className="px-4 py-3 font-medium">نزدیک‌ترین حمایت / مقاومت</th>
            <th className="px-4 py-3" />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <Row key={r.symbol} row={r} market={market} timeframe={timeframe} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

const Row = memo(function Row({ row, market, timeframe }: { row: CoinRow; market: MarketType; timeframe: Timeframe }) {
  const href = `/${market}/${encodeURIComponent(row.symbol)}?tf=${timeframe}`;
  const flash = usePriceFlash(row.livePrice);
  const s = row.scan;
  return (
    <tr className="group border-t border-white/[0.04] transition hover:bg-white/[0.03]">
      <td className="num px-4 py-3 text-xs text-slate-500">{row.rank}</td>
      <td className="px-4 py-3">
        <Link href={href} className="flex items-center gap-3">
          <CoinAvatar base={row.base} />
          <span>
            <span className="block font-bold text-white">{row.base}</span>
            <span className="block text-[11px] text-slate-500" dir="ltr">
              {row.symbol}
            </span>
          </span>
        </Link>
      </td>
      <td className="px-4 py-3">
        <span className={`num rounded px-1.5 py-0.5 font-semibold text-slate-100 ${flash}`}>
          {formatPrice(row.livePrice, row.tickSize)}
        </span>
        {row.isLive && <span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-emerald-400" title="زنده" />}
      </td>
      <td className={`num px-4 py-3 font-semibold ${row.liveChange >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
        {formatPercent(row.liveChange)}
      </td>
      <td className="num px-4 py-3 text-slate-300">{formatCompact(row.liveQuoteVolume)}</td>
      <td className="px-4 py-3">
        {!s ? (
          <span className="inline-block h-5 w-16 animate-pulse rounded-full bg-white/5" />
        ) : s.ok ? (
          <span className="flex items-center gap-2" title={s.reason}>
            <TrendBadge direction={s.direction} />
            {s.direction !== "neutral" && <span className="num text-[11px] text-slate-500">{Math.round(s.strength * 100)}%</span>}
          </span>
        ) : (
          <span className="text-xs text-rose-400" title={s.error}>
            داده در دسترس نیست
          </span>
        )}
      </td>
      <td className="px-4 py-3 text-xs">
        {s?.ok ? (
          <span className="flex flex-col gap-0.5">
            <span className="text-emerald-400/90">
              S: <span className="num">{s.nearestSupport ? formatPrice(s.nearestSupport.center, row.tickSize) : "—"}</span>
            </span>
            <span className="text-rose-400/90">
              R: <span className="num">{s.nearestResistance ? formatPrice(s.nearestResistance.center, row.tickSize) : "—"}</span>
            </span>
          </span>
        ) : (
          <span className="text-slate-600">—</span>
        )}
      </td>
      <td className="px-4 py-3 text-left">
        <Link
          href={href}
          className="rounded-lg border border-white/10 px-3 py-1.5 text-xs font-semibold text-slate-300 opacity-70 transition group-hover:border-sky-500/40 group-hover:text-white group-hover:opacity-100"
        >
          نمودار ←
        </Link>
      </td>
    </tr>
  );
});

function usePriceFlash(price: number) {
  const prev = useRef(price);
  const [cls, setCls] = useState("");
  useEffect(() => {
    if (price === prev.current) return;
    const next = price > prev.current ? "flash-up" : "flash-down";
    prev.current = price;
    setCls("");
    const id = requestAnimationFrame(() => setCls(next));
    return () => cancelAnimationFrame(id);
  }, [price]);
  return cls;
}

export function CoinAvatar({ base, size = 36 }: { base: string; size?: number }) {
  let hash = 0;
  for (const ch of base) hash = (hash * 31 + ch.charCodeAt(0)) % 360;
  return (
    <span
      className="grid shrink-0 place-items-center rounded-full font-bold text-white ring-1 ring-white/10"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.32,
        background: `linear-gradient(135deg, hsl(${hash} 70% 45%), hsl(${(hash + 50) % 360} 70% 30%))`,
      }}
    >
      {base.slice(0, 3)}
    </span>
  );
}
