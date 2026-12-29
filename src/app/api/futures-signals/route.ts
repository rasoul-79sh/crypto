import type { NextRequest } from "next/server";
import { errorResponse } from "@/lib/api-response";
import type { FuturesResponse } from "@/lib/futures/types";
import { getFuturesBacktest, getFuturesSignals } from "@/lib/toobit/futures-signal";
import { getTopMarkets } from "@/lib/toobit/markets";

const MAX_SYMBOLS = 10;

/** GET /api/futures-signals?symbols=BTC-SWAP-USDT[&focus=1] · focus=1: a coin page, served before the bulk list. */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const wanted = (sp.get("symbols") ?? "").split(",").filter(Boolean).slice(0, MAX_SYMBOLS);
  try {
    const listed = new Set((await getTopMarkets("futures")).items.map((m) => m.symbol));
    const results = await getFuturesSignals(wanted.filter((s) => listed.has(s)), sp.get("focus") === "1" ? "high" : "normal");
    const body: FuturesResponse = { results, backtest: getFuturesBacktest() };
    return Response.json(body, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return errorResponse(err);
  }
}
