import type { NextRequest } from "next/server";
import { errorResponse, jsonError } from "@/lib/api-response";
import { getSignalSummaries } from "@/lib/toobit/signal";
import { getTopMarkets } from "@/lib/toobit/markets";
import { isTimeframe } from "@/lib/types";

const MAX_SYMBOLS = 10;

/** GET /api/signals?tf=4h&symbols=BTCUSDT,ETHUSDT — short spot verdicts for the coin list. */
export async function GET(req: NextRequest) {
  const tf = req.nextUrl.searchParams.get("tf");
  if (!isTimeframe(tf)) return jsonError("تایم‌فریم نامعتبر است.", 400);
  const wanted = (req.nextUrl.searchParams.get("symbols") ?? "").split(",").filter(Boolean).slice(0, MAX_SYMBOLS);
  try {
    const listed = new Set((await getTopMarkets("spot")).items.map((m) => m.symbol));
    const results = await getSignalSummaries(wanted.filter((s) => listed.has(s)), tf);
    return Response.json({ results }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return errorResponse(err);
  }
}
