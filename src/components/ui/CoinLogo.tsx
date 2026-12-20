"use client";

import { useState } from "react";

/**
 * Normalises an exchange base asset into the ticker used by public icon sets.
 * Futures often list scaled contracts such as `1000PEPE` or `1000000MOG`.
 */
export function logoTicker(base: string): string {
  return base.replace(/^\d+/, "").toLowerCase() || base.toLowerCase();
}

/** Public icon sources, tried in order. The gradient avatar is the last resort. */
export function logoSources(base: string): string[] {
  const t = logoTicker(base);
  return [
    `https://assets.coincap.io/assets/icons/${t}@2x.png`,
    `https://cdn.jsdelivr.net/gh/spothq/cryptocurrency-icons@master/128/color/${t}.png`,
    `https://cdn.jsdelivr.net/gh/vadimmalykhin/binance-icons@main/crypto/${t}.svg`,
  ];
}

// Remember which sources failed so the same broken URL is never retried on re-render.
const failed = new Set<string>();

export function CoinAvatar({ base, size = 36 }: { base: string; size?: number }) {
  const sources = logoSources(base);
  const [idx, setIdx] = useState(0);
  const pos = sources.findIndex((s, i) => i >= idx && !failed.has(s));
  const src = pos === -1 ? undefined : sources[pos];

  if (src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- remote icons from several CDNs, no optimisation needed
      <img
        key={src}
        src={src}
        alt={base}
        width={size}
        height={size}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        className="shrink-0 rounded-full bg-white/5 object-contain ring-1 ring-white/10"
        style={{ width: size, height: size }}
        onError={() => {
          failed.add(src);
          setIdx(pos + 1);
        }}
      />
    );
  }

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
