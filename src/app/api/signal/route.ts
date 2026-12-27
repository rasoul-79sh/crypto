import type { NextRequest } from "next/server";
import { errorResponse, jsonError } from "@/lib/api-response";
import { findMarket } from "@/lib/toobit/markets";
import { getSpotSignal } from "@/lib/toobit/signal";
import { isTimeframe } from "@/lib/types";

/** GET /api/signal?symbol=BTCUSDT&tf=4h — buy / wait / avoid for spot, with the plan and its track record. */
export async function GET(req: NextRequest) {
  const symbol = req.nextUrl.searchParams.get("symbol") ?? "";
  const tf = req.nextUrl.searchParams.get("tf");
  if (!isTimeframe(tf)) return jsonError("تایم‌فریم نامعتبر است.", 400);
  if (!/^[A-Z0-9-]{2,40}$/.test(symbol)) return jsonError("نماد نامعتبر است.", 400);
  try {
    if (!(await findMarket("spot", symbol))) return jsonError(`نماد ${symbol} در فهرست اسپات نیست.`, 404, "NOT_LISTED");
    return Response.json(await getSpotSignal(symbol, tf), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return errorResponse(err);
  }
}
