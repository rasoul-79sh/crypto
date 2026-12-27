import type { NextRequest } from "next/server";
import { errorResponse, jsonError } from "@/lib/api-response";
import { CHART_KLINE_LIMIT, getKlines } from "@/lib/toobit/klines";
import { findMarket } from "@/lib/toobit/markets";
import { isMarketType, isTimeframe } from "@/lib/types";

/** GET /api/klines?market=spot&symbol=BTCUSDT&tf=1h */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const market = sp.get("market");
  const symbol = sp.get("symbol") ?? "";
  const tf = sp.get("tf");
  if (!isMarketType(market)) return jsonError("بازار نامعتبر است.", 400);
  if (!isTimeframe(tf)) return jsonError("تایم‌فریم نامعتبر است.", 400);
  if (!/^[A-Z0-9-]{2,40}$/.test(symbol)) return jsonError("نماد نامعتبر است.", 400);

  try {
    // The symbol must belong to THIS market's list — prevents spot/futures mix-ups.
    const info = await findMarket(market, symbol);
    if (!info) return jsonError(`نماد ${symbol} در فهرست ۵۰۰ ارز برتر بازار ${market} نیست.`, 404, "NOT_LISTED");
    const data = await getKlines(market, symbol, tf, {
      limit: CHART_KLINE_LIMIT,
      multiplier: info.contractMultiplier,
      maxAgeMs: 10_000, // phones without a live connection ask again every 15 s
    });
    if (data.closed.length === 0) return jsonError("Toobit هیچ کندلی برای این نماد برنگرداند.", 404, "NO_DATA");
    return Response.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return errorResponse(err);
  }
}
