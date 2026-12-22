import type { NextRequest } from "next/server";
import { directionFor, isCategoryId, type AlertsResponse, type PriceAlert } from "@/lib/alerts-core";
import { alertsStore } from "@/lib/alerts-store";
import { errorResponse, jsonError } from "@/lib/api-response";
import { getTopMarkets } from "@/lib/toobit/markets";
import { peekHourlyMoves } from "@/lib/toobit/volatility";
import { isMarketType } from "@/lib/types";

const NO_STORE = { "Cache-Control": "no-store" };

/** GET /api/alerts?v=<version the browser has> — the group's shared alerts (everyone can read). */
export async function GET(req: NextRequest) {
  try {
    const snap = await alertsStore.snapshot(Number(req.nextUrl.searchParams.get("v")) || 0);
    const active = snap.alerts.filter((a) => a.triggeredAt == null);
    const body: AlertsResponse = {
      version: snap.version,
      categories: snap.categories,
      alerts: snap.alerts,
      hourlyMoves: peekHourlyMoves(active),
    };
    return Response.json(body, { headers: NO_STORE });
  } catch (err) {
    return errorResponse(err);
  }
}

/** POST /api/alerts — create an alert (any group member). */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return jsonError("درخواست نامعتبر است.", 400);

  const { market, symbol, target, category, currentPrice } = body;
  const note = typeof body.note === "string" ? body.note.trim().slice(0, 200) : "";
  if (!isMarketType(market)) return jsonError("بازار نامعتبر است.", 400);
  if (typeof symbol !== "string" || !symbol) return jsonError("نماد نامعتبر است.", 400);
  if (typeof target !== "number" || !Number.isFinite(target) || target <= 0) return jsonError("قیمت هدف نامعتبر است.", 400);
  if (!isCategoryId(category)) return jsonError("دسته نامعتبر است.", 400);

  try {
    const { items } = await getTopMarkets(market);
    const info = items.find((m) => m.symbol === symbol);
    if (!info) return jsonError(`نماد ${symbol} در فهرست ۵۰۰ ارز برتر این بازار نیست.`, 404, "NOT_LISTED");
    // The browser's live price is fresher than the server's 15 s ticker cache.
    const price = typeof currentPrice === "number" && currentPrice > 0 ? currentPrice : info.lastPrice;

    const alert: PriceAlert = {
      id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      market,
      symbol,
      base: info.base,
      target,
      direction: directionFor(target, price),
      category,
      note,
      createdPrice: price,
      createdAt: Date.now(),
      triggeredAt: null,
      triggeredPrice: null,
    };
    await alertsStore.add(alert);
    peekHourlyMoves([alert]); // start loading its volatility right away
    return Response.json(alert, { status: 201, headers: NO_STORE });
  } catch (err) {
    return errorResponse(err);
  }
}

/** DELETE /api/alerts?scope=triggered — remove every fired alert. */
export async function DELETE(req: NextRequest) {
  if (req.nextUrl.searchParams.get("scope") !== "triggered") return jsonError("scope نامعتبر است.", 400);
  try {
    await alertsStore.clearTriggered();
    return Response.json({ ok: true }, { headers: NO_STORE });
  } catch (err) {
    return errorResponse(err);
  }
}
