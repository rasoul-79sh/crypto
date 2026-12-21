import type { NextRequest } from "next/server";
import { analyzeCandles } from "@/lib/analysis";
import { errorMessage, errorResponse, jsonError } from "@/lib/api-response";
import type { ScanItem, ScanResponse } from "@/lib/scan-types";
import { getKlines } from "@/lib/toobit/klines";
import { getTopMarkets } from "@/lib/toobit/markets";
import { isMarketType, isTimeframe } from "@/lib/types";

const MAX_SYMBOLS = 25;

/**
 * GET /api/analysis?market=spot&tf=4h&symbols=BTCUSDT,ETHUSDT
 * Runs trend + S/R analysis on closed candles for a batch of symbols.
 * Requests are throttled by the shared rate limiter and klines are cached
 * until the next candle close, so repeated scans cost nothing upstream.
 */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const market = sp.get("market");
  const tf = sp.get("tf");
  if (!isMarketType(market)) return jsonError("بازار نامعتبر است.", 400);
  if (!isTimeframe(tf)) return jsonError("تایم‌فریم نامعتبر است.", 400);
  const symbols = (sp.get("symbols") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, MAX_SYMBOLS);
  if (symbols.length === 0) return jsonError("هیچ نمادی ارسال نشده است.", 400);

  try {
    const { items } = await getTopMarkets(market);
    const bySymbol = new Map(items.map((m) => [m.symbol, m]));

    const results = await Promise.all(
      symbols.map(async (symbol): Promise<ScanItem> => {
        const info = bySymbol.get(symbol);
        if (!info) return { symbol, ok: false, error: "این نماد در فهرست این بازار نیست." };
        try {
          const k = await getKlines(market, symbol, tf, { multiplier: info.contractMultiplier, priority: "low" });
          const a = analyzeCandles(k.closed, tf);
          return {
            symbol,
            ok: true,
            direction: a.trend.direction,
            strength: a.trend.strength,
            reason: a.trend.reason,
            lastClose: a.lastClose,
            basedOnCandleTime: a.basedOnCandleTime,
            nearestSupport: a.levels.supports[0] ?? null,
            nearestResistance: a.levels.resistances[0] ?? null,
          };
        } catch (err) {
          return { symbol, ok: false, error: errorMessage(err) };
        }
      }),
    );

    const body: ScanResponse = { market, timeframe: tf, generatedAt: Date.now(), results };
    return Response.json(body, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return errorResponse(err);
  }
}
