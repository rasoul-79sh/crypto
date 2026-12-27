"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { CoinAvatar } from "@/components/ui/CoinLogo";
import { hasCrossed, playAlarm, showSystemNotification, type PriceAlert } from "@/lib/alerts";
import { formatPrice } from "@/lib/format";
import { getAlerts, markTriggered, pushAlertPrice, subscribeAlerts, useAlerts, watchHourlyMoves } from "@/lib/my-alerts";
import { getToobitStream, type RawRealtimePush } from "@/lib/toobit/stream";

interface Toast {
  id: string;
  alert: PriceAlert;
  price: number;
}

/**
 * Mounted once in the root layout, on every page:
 * - streams the live price of every coin that has an active alert in this
 *   browser (and shares those prices with the header, bells and alerts page);
 * - when a price crosses its target, marks the alert as fired and announces it
 *   (sound + browser notification + toast).
 */
export function AlertWatcher() {
  const alerts = useAlerts();
  const [toasts, setToasts] = useState<Toast[]>([]);

  const watchKey = useMemo(
    () =>
      [...new Set(alerts.filter((a) => a.triggeredAt == null).map((a) => `${a.market}|${a.symbol}`))].sort().join(","),
    [alerts],
  );

  // Live prices + crossing detection.
  useEffect(() => {
    if (!watchKey) return;
    const stream = getToobitStream();
    const coins = watchKey.split(",").map((entry) => {
      const [market, symbol] = entry.split("|") as [PriceAlert["market"], string];
      return { market, symbol };
    });
    const unsubs = coins.map(({ market, symbol }) => {
      return stream.subscribe("realtimes", symbol, (msg) => {
        const d = msg.data[msg.data.length - 1] as RawRealtimePush | undefined;
        const price = Number(d?.c);
        if (!(price > 0)) return;
        pushAlertPrice(market, symbol, price);
        for (const a of getAlerts()) {
          if (a.market !== market || a.symbol !== symbol || a.triggeredAt != null || !hasCrossed(a, price)) continue;
          // Only the tab that marks it first makes the sound and the notification.
          if (markTriggered(a.id, price)) fire(a, price);
        }
      });
    });
    const stopMoves = watchHourlyMoves(coins);
    return () => {
      unsubs.forEach((u) => u());
      stopMoves();
    };
  }, [watchKey]);

  // Every open tab of this browser shows the message when an active alert becomes fired.
  useEffect(() => {
    const isActive = (a: PriceAlert) => a.triggeredAt == null;
    let active = new Set(getAlerts().filter(isActive).map((a) => a.id));
    return subscribeAlerts(() => {
      const list = getAlerts();
      const fired = list.filter((a) => !isActive(a) && active.has(a.id));
      active = new Set(list.filter(isActive).map((a) => a.id));
      if (fired.length) setToasts((t) => [...t, ...fired.map((a) => ({ id: a.id, alert: a, price: a.triggeredPrice ?? a.target }))]);
    });
  }, []);

  if (toasts.length === 0) return null;
  return (
    <div className="fixed bottom-[calc(1rem+env(safe-area-inset-bottom))] left-4 z-50 flex w-[min(360px,calc(100vw-2rem))] flex-col gap-2">
      {toasts.map(({ id, alert, price }) => (
        <div key={id} role="alert" className="glass card-alarm flex items-start gap-3 rounded-xl p-3 shadow-2xl shadow-black/50">
          <CoinAvatar base={alert.base} size={32} />
          <div className="min-w-0 flex-1 text-sm">
            <p className="flex items-center gap-1.5 font-bold text-amber-300">
              هشدار قیمت {alert.base}
            </p>
            <p className="mt-0.5 text-slate-300">
              قیمت {alert.direction === "up" ? "به بالای" : "به زیر"} <span className="num">{formatPrice(alert.target)}</span> رسید
              {" · "}الان <span className="num">{formatPrice(price)}</span>
            </p>
            {alert.note && <p className="mt-0.5 text-xs text-slate-400">{alert.note}</p>}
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
    `هشدار ${a.base} (${a.market === "spot" ? "اسپات" : "فیوچرز"})`,
    `قیمت به ${side} ${formatPrice(a.target)} رسید. قیمت فعلی: ${formatPrice(price)}`,
    `/${a.market}/${encodeURIComponent(a.symbol)}`,
  );
}
