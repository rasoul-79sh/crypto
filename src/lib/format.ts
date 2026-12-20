/** Number of decimals implied by a tick size such as 0.001 → 3. */
export function decimalsFromTick(tick: number): number {
  if (!(tick > 0)) return 4;
  const s = tick.toString();
  if (s.includes("e-")) return Number(s.split("e-")[1]);
  const idx = s.indexOf(".");
  return idx === -1 ? 0 : s.length - idx - 1;
}

export function priceDecimals(price: number, tick?: number): number {
  if (tick && tick > 0) return Math.min(decimalsFromTick(tick), 10);
  if (!Number.isFinite(price) || price === 0) return 2;
  const abs = Math.abs(price);
  if (abs >= 1000) return 2;
  if (abs >= 1) return 4;
  return Math.min(10, Math.ceil(-Math.log10(abs)) + 4);
}

export function formatPrice(price: number, tick?: number): string {
  if (!Number.isFinite(price)) return "—";
  const d = priceDecimals(price, tick);
  return price.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
}

export function formatCompact(value: number): string {
  if (!Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 }).format(value);
}

export function formatPercent(value: number): string {
  if (!Number.isFinite(value)) return "—";
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(2)}%`;
}

export function formatTime(ms: number): string {
  return new Date(ms).toLocaleString("fa-IR", {
    hour: "2-digit",
    minute: "2-digit",
    month: "short",
    day: "numeric",
  });
}
