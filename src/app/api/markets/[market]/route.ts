import { errorResponse, jsonError } from "@/lib/api-response";
import { getTopMarkets } from "@/lib/toobit/markets";
import { isMarketType } from "@/lib/types";

/** GET /api/markets/spot | /api/markets/futures — top 500 tradable markets by 24h quote volume. */
export async function GET(_req: Request, ctx: { params: Promise<{ market: string }> }) {
  const { market } = await ctx.params;
  if (!isMarketType(market)) return jsonError("بازار نامعتبر است (spot یا futures).", 400);
  try {
    const data = await getTopMarkets(market);
    return Response.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return errorResponse(err);
  }
}
