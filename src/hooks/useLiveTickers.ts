"use client";

import { useEffect, useRef, useState } from "react";
import { getToobitStream, type RawRealtimePush } from "@/lib/toobit/stream";

export interface LiveTicker {
  price: number;
  changePercent: number;
  quoteVolume: number;
  updatedAt: number;
}

/**
 * Subscribes to Toobit's `realtimes` stream for the given symbols and returns
 * the latest price per symbol. State updates are batched to once per second
 * so 100 symbols do not re-render the table on every tick.
 */
export function useLiveTickers(symbols: string[]): Record<string, LiveTicker> {
  const [tickers, setTickers] = useState<Record<string, LiveTicker>>({});
  const buffer = useRef<Record<string, LiveTicker>>({});
  const key = symbols.join(",");

  useEffect(() => {
    if (!key) return;
    const stream = getToobitStream();
    const list = key.split(",");
    const unsubs = list.map((symbol) =>
      stream.subscribe("realtimes", symbol, (msg) => {
        const d = msg.data[msg.data.length - 1] as RawRealtimePush | undefined;
        if (!d) return;
        const price = Number(d.c);
        if (!(price > 0)) return;
        const open = Number(d.o);
        const m = Number(d.m);
        buffer.current[symbol] = {
          price,
          changePercent: Number.isFinite(m) ? m * 100 : open > 0 ? ((price - open) / open) * 100 : 0,
          quoteVolume: Number(d.qv),
          updatedAt: Date.now(),
        };
      }),
    );
    const flush = setInterval(() => {
      const pending = buffer.current;
      if (Object.keys(pending).length === 0) return;
      buffer.current = {};
      setTickers((prev) => ({ ...prev, ...pending }));
    }, 1_000);
    return () => {
      unsubs.forEach((u) => u());
      clearInterval(flush);
      buffer.current = {};
      setTickers({});
    };
  }, [key]);

  return tickers;
}
