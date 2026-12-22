import type { NextRequest } from "next/server";
import { peekHourlyMoves } from "@/lib/toobit/volatility";
import { isMarketType, type MarketType } from "@/lib/types";

const MAX_ITEMS = 100;

/**
 * GET /api/volatility?items=futures:BTC-SWAP-USDT,spot:ETHUSDT
 * Typical hourly move of each coin; null while it is still being loaded.
 */
export async function GET(req: NextRequest) {
  const items: { market: MarketType; symbol: string }[] = [];
  for (const entry of (req.nextUrl.searchParams.get("items") ?? "").split(",").slice(0, MAX_ITEMS)) {
    const [market, symbol] = entry.split(":");
    if (isMarketType(market) && symbol && /^[\w-]{1,40}$/.test(symbol)) items.push({ market, symbol });
  }
  return Response.json(peekHourlyMoves(items), { headers: { "Cache-Control": "no-store" } });
}
