import "server-only";
import { InsufficientDataError } from "@/lib/analysis";
import { TtlCache } from "@/lib/cache";
import { msUntilNextClose } from "@/lib/candles";
import { backtest, noTradeView, runPullback, trendReader } from "@/lib/futures/pullback";
import { MIN_CANDLES } from "@/lib/futures/structure";
import { addRecords } from "@/lib/futures/trade";
import { findTrendLines, LINE_WINDOW } from "@/lib/futures/trendlines";
import { NO_RECORD, SHORT_WINDOWS, WINDOWS, type BacktestComparison, type FuturesResult, type TrendLines } from "@/lib/futures/types";
import { TIMEFRAME_MS, type Candle, type Timeframe } from "@/lib/types";
import { getKlines, isBehind } from "./klines";
import type { Priority } from "./rate-limiter";

/** Large coins on which the rule is tested. */
const POOL = ["BTC", "ETH", "SOL", "XRP", "BNB", "DOGE", "ADA", "LINK", "AVAX", "SUI", "LTC", "DOT", "TRX", "NEAR", "APT", "ARB", "OP", "UNI", "AAVE", "FIL"].map((c) => `${c}-SWAP-USDT`);
const POOL_TTL = 12 * 60 * 60_000;
/** Pages of 1000 candles (about 10 days each) of 15m history for the test. */
const POOL_PAGES = 3;
const DAY = TIMEFRAME_MS["1d"];
const TOO_NEW = "سابقه این ارز برای تحلیل کافی نیست.";

const results = new TtlCache<FuturesResult>(1_500);
/** Daily, 4h and 1h candles change rarely; keeping them saves most downloads. */
const bigCandles = new TtlCache<Candle[]>(1_800);
const pools = new TtlCache<BacktestComparison>(1);

/** Lets other requests run between slices of the calculation. */
const pause = () => new Promise<void>((r) => setImmediate(r));

const ttlOf = (candles: Candle[], tf: Timeframe) => {
  const last = candles[candles.length - 1];
  const next = msUntilNextClose(tf);
  return last && isBehind(last.time, tf) ? Math.min(20_000, next) : next;
};

const download = async (symbol: string, tf: Timeframe, limit: number, priority: Priority, endTime?: number) =>
  (await getKlines("futures", symbol, tf, { limit: Math.min(1000, limit), priority, maxAgeMs: 0, endTime })).closed;

/** Candles needed to know the last window at every moment of `days` past days. */
const needed = (tf: Timeframe, days: number) => WINDOWS[tf] + Math.ceil((days * DAY) / TIMEFRAME_MS[tf]) + 2;

const bigOf = (symbol: string, tf: "1h" | "4h" | "1d", priority: Priority) =>
  bigCandles.getOrLoad(`${symbol}:${tf}`, async () => {
    const value = await download(symbol, tf, Math.max(LINE_WINDOW + 2, needed(tf, 11)), priority);
    return { value, ttlMs: ttlOf(value, tf) };
  });

async function loadSignal(symbol: string, priority: Priority): Promise<{ value: FuturesResult; ttlMs: number }> {
  const [d1, h4] = await Promise.all([bigOf(symbol, "1d", priority), bigOf(symbol, "4h", priority)]);
  const enough = h4.length >= MIN_CANDLES && d1.length >= MIN_CANDLES;
  const { trends, side } = trendReader({ "1d": d1, "4h": h4, "1h": [] })(Date.now());
  // Without agreement there can be no entry, so 15m is only needed for its trend lines.
  const trade = enough && side !== null;
  const [h1, m15] = await Promise.all([bigOf(symbol, "1h", priority), download(symbol, "15m", trade ? 1000 : LINE_WINDOW + 2, priority)]);
  const lines: TrendLines = { "15m": findTrendLines(m15, "15m"), "1h": findTrendLines(h1, "1h"), "4h": findTrendLines(h4, "4h") };
  const ttlMs = Math.min(ttlOf(m15, "15m"), ttlOf(h1, "1h"), ttlOf(h4, "4h"), ttlOf(d1, "1d"));
  if (!enough) return { value: { symbol, ok: false, error: TOO_NEW, retryable: false, lines }, ttlMs };
  if (!trade) return { value: { symbol, ok: true, lastClose: h4[h4.length - 1].close, lines, ...noTradeView(trends) }, ttlMs };
  if (m15.length === 0) throw new InsufficientDataError(0, WINDOWS["15m"]);
  const view = await runPullback({ "1d": d1, "4h": h4, "1h": h1, "15m": m15 }, WINDOWS, pause);
  return { value: { symbol, ok: true, lastClose: m15[m15.length - 1].close, lines, ...view }, ttlMs };
}

/** The same rule on several weeks of large coins, with the chosen windows and with 30 candles everywhere. */
const loadPool = () =>
  pools.getOrLoad("pool", async () => {
    const out: BacktestComparison = { coins: 0, days: 0, current: NO_RECORD, short: NO_RECORD };
    const start = WINDOWS["15m"];
    for (const symbol of POOL) {
      try {
        let m15: Candle[] = [];
        for (let page = 0; page < POOL_PAGES; page++) {
          const older = await download(symbol, "15m", 1000, "normal", m15[0] ? m15[0].time - 1 : undefined);
          const fresh = m15[0] ? older.filter((c) => c.time < m15[0].time) : older;
          if (fresh.length === 0) break;
          m15 = [...fresh, ...m15];
        }
        const days = (m15.length * TIMEFRAME_MS["15m"]) / DAY;
        if (days < 5) continue;
        const [d1, h4, h1] = await Promise.all((["1d", "4h", "1h"] as const).map((tf) => download(symbol, tf, needed(tf, days), "normal")));
        const data = { "1d": d1, "4h": h4, "1h": h1, "15m": m15 };
        out.current = addRecords(out.current, (await backtest(data, WINDOWS, start, pause)).record);
        out.short = addRecords(out.short, (await backtest(data, SHORT_WINDOWS, start, pause)).record);
        out.coins++;
        out.days = Math.max(out.days, Math.round(days));
      } catch {
        // Not listed or not reachable: the others still count.
      }
    }
    return { value: out, ttlMs: out.coins >= 10 ? POOL_TTL : 60_000 };
  });

/** Ready comparison, or null while it is computed in the background; the page asks again. */
export function getFuturesBacktest(): BacktestComparison | null {
  const ready = pools.get("pool");
  if (!ready) void loadPool().catch(() => {});
  return ready ?? null;
}

export async function getFuturesSignals(symbols: string[], priority: Priority): Promise<FuturesResult[]> {
  return Promise.all(
    symbols.map(async (symbol): Promise<FuturesResult> => {
      try {
        return await results.getOrLoad(symbol, () => loadSignal(symbol, priority));
      } catch (err) {
        const few = err instanceof InsufficientDataError;
        return { symbol, ok: false, error: few ? TOO_NEW : (err as Error).message, retryable: !few };
      }
    }),
  );
}
