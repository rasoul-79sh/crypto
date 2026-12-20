"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { CoinAvatar } from "@/components/ui/CoinLogo";
import { getAlerts, hasCrossed, markTriggered, playAlarm, showSystemNotification, useAlerts, type PriceAlert } from "@/lib/alerts";
import { formatPrice } from "@/lib/format";
import { getToobitStream, type RawRealtimePush } from "@/lib/toobit/stream";

interface Toast {
  id: string;
  alert: PriceAlert;
  price: number;
}

/**
 * Mounted once in the root layout: watches the live price of every symbol that
 * has an active alert (on any page) and fires sound + browser notification +
 * an in-page toast when the price crosses the target.
 */
export function AlertWatcher() {
  const alerts = useAlerts();
  const [toasts, setToasts] = useState<Toast[]>([]);

  const symbolsKey = useMemo(
    () => [...new Set(alerts.filter((a) => a.triggeredAt == null).map((a) => a.symbol))].sort().join(","),
    [alerts],
  );

  useEffect(() => {
    if (!symbolsKey) return;
    const stream = getToobitStream();
    const unsubs = symbolsKey.split(",").map((symbol) =>
      stream.subscribe("realtimes", symbol, (msg) => {
        const d = msg.data[msg.data.length - 1] as RawRealtimePush | undefined;
        const price = Number(d?.c);
        if (!(price > 0)) return;
        for (const a of getAlerts()) {
          if (a.symbol !== symbol || a.triggeredAt != null || !hasCrossed(a, price)) continue;
          markTriggered(a.id, price);
          fire(a, price);
          setToasts((t) => [...t.filter((x) => x.id !== a.id), { id: a.id, alert: a, price }]);
        }
      }),
    );
    return () => unsubs.forEach((u) => u());
  }, [symbolsKey]);

  if (toasts.length === 0) return null;
  return (
    <div className="fixed bottom-4 left-4 z-50 flex w-[min(360px,calc(100vw-2rem))] flex-col gap-2">
      {toasts.map(({ id, alert, price }) => (
        <div key={id} role="alert" className="glass flex items-start gap-3 rounded-xl border-amber-400/40 p-3 shadow-2xl shadow-black/50">
          <CoinAvatar base={alert.base} size={32} />
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-bold text-amber-300">🔔 هشدار قیمت {alert.base}</p>
            <p className="mt-0.5 text-slate-300">
              قیمت {alert.direction === "up" ? "به بالای" : "به زیر"} <span className="num">{formatPrice(alert.target)}</span> رسید
              {" · "}الان <span className="num">{formatPrice(price)}</span>
            </p>
            <Link href={`/${alert.market}/${encodeURIComponent(alert.symbol)}`} className="mt-1 inline-block text-xs text-sky-400 hover:underline">
              مشاهده نمودار ←
            </Link>
          </div>
          <button
            onClick={() => setToasts((t) => t.filter((x) => x.id !== id))}
            className="rounded-md px-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
            aria-label="بستن"
          >
            ✕
          </button>
        </div>
      ))}
    </div>
  );
}

function fire(a: PriceAlert, price: number) {
  playAlarm();
  const side = a.direction === "up" ? "بالای" : "زیر";
  showSystemNotification(
    `هشدار قیمت ${a.base} (${a.market === "spot" ? "اسپات" : "فیوچرز"})`,
    `قیمت به ${side} ${formatPrice(a.target)} رسید. قیمت فعلی: ${formatPrice(price)}`,
    `/${a.market}/${encodeURIComponent(a.symbol)}`,
  );
}
