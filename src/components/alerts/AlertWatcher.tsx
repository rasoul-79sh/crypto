"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { CoinAvatar } from "@/components/ui/CoinLogo";
import { hasCrossed, playAlarm, showSystemNotification, type PriceAlert } from "@/lib/alerts";
import { formatPrice } from "@/lib/format";
import {
  getSharedAlerts,
  getWatchedCategories,
  markNotified,
  pushAlertPrice,
  reportTriggered,
  subscribeSharedAlerts,
  useCategoryName,
  useSharedAlerts,
  wasNotified,
} from "@/lib/shared-alerts";
import { getToobitStream, type RawRealtimePush } from "@/lib/toobit/stream";
import { CategoryDot } from "./AlertBits";

interface Toast {
  id: string;
  alert: PriceAlert;
  price: number;
}

/** A fired alert reported by someone else is still announced here if it fired this recently. */
const RECENT_MS = 10 * 60_000;

/**
 * Mounted once in the root layout, on every page:
 * - streams the live price of every coin with an active shared alert
 *   (and shares those prices with the header, bells and alerts page);
 * - when a price crosses its target, reports it to the server so the alert
 *   is marked fired for the whole group;
 * - announces fired alerts (sound + browser notification + toast) only for
 *   the categories this viewer follows.
 */
export function AlertWatcher() {
  const { alerts } = useSharedAlerts();
  const categoryName = useCategoryName();
  const [toasts, setToasts] = useState<Toast[]>([]);

  const watchKey = useMemo(
    () =>
      [...new Set(alerts.filter((a) => a.triggeredAt == null).map((a) => `${a.market}|${a.symbol}`))].sort().join(","),
    [alerts],
  );

  const announce = (a: PriceAlert, price: number) => {
    if (wasNotified(a.id)) return;
    markNotified(a.id);
    if (!getWatchedCategories().includes(a.category)) return;
    fire(a, price, categoryName(a.category));
    setToasts((t) => [...t.filter((x) => x.id !== a.id), { id: a.id, alert: a, price }]);
  };

  // Live prices + crossing detection.
  useEffect(() => {
    if (!watchKey) return;
    const stream = getToobitStream();
    const unsubs = watchKey.split(",").map((entry) => {
      const [market, symbol] = entry.split("|") as [PriceAlert["market"], string];
      return stream.subscribe("realtimes", symbol, (msg) => {
        const d = msg.data[msg.data.length - 1] as RawRealtimePush | undefined;
        const price = Number(d?.c);
        if (!(price > 0)) return;
        pushAlertPrice(market, symbol, price);
        for (const a of getSharedAlerts().alerts) {
          if (a.market !== market || a.symbol !== symbol || a.triggeredAt != null || !hasCrossed(a, price)) continue;
          void reportTriggered(a.id, price);
          announce({ ...a, triggeredAt: Date.now(), triggeredPrice: price }, price);
        }
      });
    });
    return () => unsubs.forEach((u) => u());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watchKey]);

  // Alerts fired in someone else's browser show up through polling.
  useEffect(() => {
    const check = () => {
      const now = Date.now();
      for (const a of getSharedAlerts().alerts) {
        if (a.triggeredAt == null || wasNotified(a.id)) continue;
        if (now - a.triggeredAt > RECENT_MS) {
          markNotified(a.id); // old news: never announce it later
          continue;
        }
        announce(a, a.triggeredPrice ?? a.target);
      }
    };
    return subscribeSharedAlerts(check);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (toasts.length === 0) return null;
  return (
    <div className="fixed bottom-4 left-4 z-50 flex w-[min(360px,calc(100vw-2rem))] flex-col gap-2">
      {toasts.map(({ id, alert, price }) => (
        <div key={id} role="alert" className="glass card-alarm flex items-start gap-3 rounded-xl p-3 shadow-2xl shadow-black/50">
          <CoinAvatar base={alert.base} size={32} />
          <div className="min-w-0 flex-1 text-sm">
            <p className="flex items-center gap-1.5 font-bold text-amber-300">
              <CategoryDot id={alert.category} size={10} />
              هشدار قیمت {alert.base}
              <span className="text-[11px] font-normal text-slate-400">· {categoryName(alert.category)}</span>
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

function fire(a: PriceAlert, price: number, category: string) {
  playAlarm();
  const side = a.direction === "up" ? "بالای" : "زیر";
  showSystemNotification(
    `هشدار ${a.base} (${a.market === "spot" ? "اسپات" : "فیوچرز"}) · ${category}`,
    `قیمت به ${side} ${formatPrice(a.target)} رسید. قیمت فعلی: ${formatPrice(price)}`,
    `/${a.market}/${encodeURIComponent(a.symbol)}`,
  );
}
