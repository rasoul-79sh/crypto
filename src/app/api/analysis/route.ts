import type { NextRequest } from "next/server";
import { analyzeCandles } from "@/lib/analysis";
import { errorMessage, errorResponse, jsonError } from "@/lib/api-response";
import type { ScanItem, ScanResponse, ScanRsi } from "@/lib/scan-types";
import { rsi } from "@/lib/analysis/indicators";
import { freshBullish } from "@/lib/analysis/reversals";
import { TtlCache } from "@/lib/cache";
import { msUntilNextClose, rsiDataProblem } from "@/lib/candles";
import { TABLE_RSI_PERIOD } from "@/lib/rsi";
import { getKlines, isBehind } from "@/lib/toobit/klines";
import { getTopMarkets } from "@/lib/toobit/markets";
import { isMarketType, isTimeframe, type Candle, type MarketSummary, type Timeframe } from "@/lib/types";

const MAX_SYMBOLS = 25;

/**
 * Finished results per market + symbol + timeframe. Everything here depends on closed
 * candles only, so a result stays exact until the next candle closes and is computed
 * once for all visitors.
 */
const scanCache = new TtlCache<ScanItem>(8_000);

function scanRsi(closed: Candle[], tf: Timeframe): ScanRsi {
  const problem = rsiDataProblem(closed, tf, TABLE_RSI_PERIOD);
  if (problem) return { ok: false, reason: problem };
  const { state } = rsi(closed.map((c) => c.close), TABLE_RSI_PERIOD);
  if (!state) return { ok: false, reason: "تعداد کندل کافی نیست." };
  return { ok: true, time: closed[closed.length - 1].time, ...state };
}

async function scanSymbol(info: MarketSummary, tf: Timeframe, priority: "normal" | "low"): Promise<ScanItem> {
  const { market, symbol } = info;
  return scanCache.getOrLoad(`${market}:${symbol}:${tf}`, async () => {
    // maxAgeMs 0: the result is cached, there is no need to also keep 500 candles in memory.
    const { closed } = await getKlines(market, symbol, tf, {
      multiplier: info.contractMultiplier,
      priority,
      maxAgeMs: 0,
    });
    const last = closed[closed.length - 1];
    // Expires exactly at the next close. A candle that is late is asked for again soon.
    const ttlMs = last && !isBehind(last.time, tf) ? msUntilNextClose(tf) : Math.min(20_000, msUntilNextClose(tf));
    const rsiState = scanRsi(closed, tf);
    try {
      const a = analyzeCandles(closed, tf);
      return {
        ttlMs,
        value: {
          symbol,
          ok: true,
          direction: a.trend.direction,
          strength: a.trend.strength,
          reason: a.trend.reason,
          lastClose: a.lastClose,
          basedOnCandleTime: a.basedOnCandleTime,
          nearestSupport: a.levels.supports[0] ?? null,
          nearestResistance: a.levels.resistances[0] ?? null,
          reversal: freshBullish(closed),
          rsi: rsiState,
        },
      };
    } catch (err) {
      // Not enough candles for the trend; the RSI may still be fine.
      return { ttlMs, value: { symbol, ok: false, error: errorMessage(err), retryable: false, rsi: rsiState } };
    }
  });
}

const failed = (symbol: string, error: string, retryable: boolean): ScanItem => ({
  symbol,
  ok: false,
  error,
  retryable,
  rsi: { ok: false, reason: error },
});

/**
 * GET /api/analysis?market=spot&tf=4h&symbols=BTCUSDT,ETHUSDT[&focus=1]
 * focus=1: the timeframe on screen, downloaded before the others.
 * Runs trend + S/R + RSI analysis on closed candles for a batch of symbols.
 * Requests are throttled by the shared rate limiter and results are cached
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
        if (!info) return failed(symbol, "این نماد در فهرست این بازار نیست.", false);
        try {
          return await scanSymbol(info, tf, sp.get("focus") === "1" ? "normal" : "low");
        } catch (err) {
          return failed(symbol, errorMessage(err), true); // download failed: not cached
        }
      }),
    );

    const body: ScanResponse = { market, timeframe: tf, generatedAt: Date.now(), results };
    return Response.json(body, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return errorResponse(err);
  }
}
