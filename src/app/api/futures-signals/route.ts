import type { NextRequest } from "next/server";
import { errorResponse, jsonError } from "@/lib/api-response";
import { isStrategy, type FuturesResponse } from "@/lib/futures/types";
import { getFuturesPool, getFuturesSignals } from "@/lib/toobit/futures-signal";
import { getTopMarkets } from "@/lib/toobit/markets";
import { isTimeframe } from "@/lib/types";

const MAX_SYMBOLS = 10;

/**
 * GET /api/futures-signals?strategy=patterns|mtf&tf=1h&symbols=BTC-SWAP-USDT[&focus=1]
 * `tf` only matters for `patterns`. focus=1: a coin page, served before the bulk list.
 */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const strategy = sp.get("strategy");
  const tf = sp.get("tf");
  if (!isStrategy(strategy)) return jsonError("استراتژی نامعتبر است.", 400);
  if (!isTimeframe(tf)) return jsonError("تایم‌فریم نامعتبر است.", 400);
  const wanted = (sp.get("symbols") ?? "").split(",").filter(Boolean).slice(0, MAX_SYMBOLS);
  try {
    const listed = new Set((await getTopMarkets("futures")).items.map((m) => m.symbol));
    const results = await getFuturesSignals(wanted.filter((s) => listed.has(s)), strategy, tf, sp.get("focus") === "1" ? "high" : "normal");
    const body: FuturesResponse = { results, pool: getFuturesPool(strategy, tf) };
    return Response.json(body, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return errorResponse(err);
  }
}
