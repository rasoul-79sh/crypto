import type { NextRequest } from "next/server";
import { hasCrossed } from "@/lib/alerts-core";
import { alertsStore } from "@/lib/alerts-store";
import { errorResponse, jsonError } from "@/lib/api-response";
import { getTopMarkets } from "@/lib/toobit/markets";

/**
 * POST /api/alerts/:id/trigger  { price }
 *
 * Any open browser that sees the live price cross the target reports it here,
 * so the alert is marked as fired for the whole group (first report wins).
 * The report is checked against the server's own 24h high/low so a bogus
 * price cannot fire an alert the market never reached.
 */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => null)) as { price?: unknown } | null;
  const price = typeof body?.price === "number" ? body.price : Number.NaN;
  try {
    const alert = await alertsStore.find(id);
    if (!alert) return jsonError("هشدار پیدا نشد.", 404);
    if (alert.triggeredAt != null) return Response.json(alert);
    if (!hasCrossed(alert, price)) return jsonError("قیمت هنوز به هدف نرسیده است.", 409);

    const info = (await getTopMarkets(alert.market).catch(() => null))?.items.find((m) => m.symbol === alert.symbol);
    if (info) {
      // Allow 2% slack for the 15 s ticker cache lagging behind the live stream.
      const plausible =
        alert.direction === "up"
          ? Math.max(info.high24h, info.lastPrice) >= alert.target * 0.98
          : Math.min(info.low24h, info.lastPrice) <= alert.target * 1.02;
      if (!plausible) return jsonError("قیمت گزارش‌شده با داده‌های بازار هم‌خوانی ندارد.", 409);
    }

    const updated = await alertsStore.markTriggered(id, price);
    return Response.json(updated ?? (await alertsStore.find(id)), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return errorResponse(err);
  }
}
