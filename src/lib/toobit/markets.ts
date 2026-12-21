import "server-only";
import { TtlCache } from "@/lib/cache";
import type { MarketSummary, MarketsResponse, MarketType } from "@/lib/types";
import { toobitPublicGet } from "./rest";

/* ---------- Raw Toobit payloads (only the fields we use) ---------- */

interface RawFilter {
  filterType: string;
  tickSize?: string;
}

interface RawSpotSymbol {
  symbol: string;
  status: string;
  baseAsset: string;
  baseAssetName?: string;
  quoteAsset: string;
  filters?: RawFilter[];
}

interface RawContract {
  symbol: string; // e.g. BTC-SWAP-USDT
  status: string;
  baseAsset: string;
  quoteAsset: string;
  underlying?: string;
  marginToken?: string;
  inverse?: boolean;
  isInverse?: boolean;
  contractMultiplier?: string;
  filters?: RawFilter[];
}

interface RawCoin {
  coinId: string;
  coinFullName?: string;
}

interface RawExchangeInfo {
  symbols?: RawSpotSymbol[];
  contracts?: RawContract[];
  coins?: RawCoin[];
}

interface RawTicker {
  t: string | number;
  s: string;
  o: string;
  h: string;
  l: string;
  c: string;
  v: string;
  qv: string;
  pc?: string;
  pcp?: string;
}

/* ---------- Selection rules ---------- */

export const TOP_N = 500;
const QUOTE = "USDT";

/** Stablecoins and fiat-pegged assets are not useful for trend analysis. */
const EXCLUDED_BASES = new Set([
  "USDT", "USDC", "FDUSD", "TUSD", "DAI", "USDE", "USDD", "PYUSD", "BUSD", "USDP",
  "EURT", "EURC", "USD1", "RLUSD", "USDS", "GUSD", "LUSD", "FRAX", "UST", "USTC",
]);

/** Leveraged tokens such as BTC3L / ETH5S are not the underlying coin. */
const LEVERAGED_TOKEN = /\d+[LS]$/;

const exchangeInfoCache = new TtlCache<RawExchangeInfo>(4);
const tickerCache = new TtlCache<RawTicker[]>(4);
const marketsCache = new TtlCache<MarketsResponse>(4);

const EXCHANGE_INFO_TTL = 10 * 60_000;
const TICKER_TTL = 15_000;

async function getExchangeInfo(): Promise<RawExchangeInfo> {
  return exchangeInfoCache.getOrLoad("info", async () => ({
    value: await toobitPublicGet<RawExchangeInfo>("/api/v1/exchangeInfo"),
    ttlMs: EXCHANGE_INFO_TTL,
  }));
}

async function getTickers(market: MarketType): Promise<RawTicker[]> {
  const path = market === "spot" ? "/quote/v1/ticker/24hr" : "/quote/v1/contract/ticker/24hr";
  return tickerCache.getOrLoad(market, async () => {
    const data = await toobitPublicGet<RawTicker[]>(path);
    if (!Array.isArray(data)) throw new Error("Unexpected ticker payload");
    return { value: data, ttlMs: TICKER_TTL };
  });
}

const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : Number.parseFloat(String(v ?? ""));
  return Number.isFinite(n) ? n : Number.NaN;
};

function tickSizeOf(filters: RawFilter[] | undefined): number {
  const f = filters?.find((x) => x.filterType === "PRICE_FILTER");
  const n = num(f?.tickSize);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

interface Candidate {
  symbol: string;
  base: string;
  name: string;
  tickSize: number;
  multiplier: number;
}

function spotCandidates(info: RawExchangeInfo): Candidate[] {
  const names = new Map((info.coins ?? []).map((c) => [c.coinId, c.coinFullName ?? c.coinId]));
  return (info.symbols ?? [])
    .filter((s) => s.status === "TRADING" && s.quoteAsset === QUOTE)
    .filter((s) => !EXCLUDED_BASES.has(s.baseAsset) && !LEVERAGED_TOKEN.test(s.baseAsset))
    .map((s) => ({
      symbol: s.symbol,
      base: s.baseAsset,
      name: names.get(s.baseAsset) ?? s.baseAssetName ?? s.baseAsset,
      tickSize: tickSizeOf(s.filters),
      multiplier: 1,
    }));
}

function futuresCandidates(info: RawExchangeInfo): Candidate[] {
  const names = new Map((info.coins ?? []).map((c) => [c.coinId, c.coinFullName ?? c.coinId]));
  return (info.contracts ?? [])
    .filter((c) => c.status === "TRADING")
    .filter((c) => !(c.inverse ?? c.isInverse ?? false)) // USDT-margined linear perpetuals only
    .filter((c) => (c.marginToken ?? c.quoteAsset) === QUOTE)
    .map((c) => {
      const base = c.underlying || c.baseAsset.split("-")[0];
      const mult = num(c.contractMultiplier);
      return {
        symbol: c.symbol,
        base,
        name: names.get(base) ?? base,
        tickSize: tickSizeOf(c.filters),
        multiplier: Number.isFinite(mult) && mult > 0 ? mult : 1,
      };
    })
    .filter((c) => !EXCLUDED_BASES.has(c.base));
}

/**
 * Builds the ranked list for one market. Spot and futures are computed from
 * completely separate symbol lists and ticker endpoints, so they never mix.
 */
async function buildMarkets(market: MarketType): Promise<MarketsResponse> {
  const [info, tickers] = await Promise.all([getExchangeInfo(), getTickers(market)]);
  const candidates = market === "spot" ? spotCandidates(info) : futuresCandidates(info);
  const tickerBySymbol = new Map(tickers.map((t) => [t.s, t]));

  // Keep a single market per coin (the most liquid one) to avoid duplicates.
  const bestByBase = new Map<string, MarketSummary>();
  for (const c of candidates) {
    const t = tickerBySymbol.get(c.symbol);
    if (!t) continue;
    const last = num(t.c);
    const quoteVolume = num(t.qv);
    if (!(last > 0) || !(quoteVolume > 0)) continue; // no trading activity => not tradable in practice
    const open = num(t.o);
    const pcp = num(t.pcp);
    const changePercent = Number.isFinite(pcp)
      ? pcp * 100
      : open > 0
        ? ((last - open) / open) * 100
        : 0;

    const summary: MarketSummary = {
      market,
      symbol: c.symbol,
      base: c.base,
      quote: QUOTE,
      name: c.name,
      rank: 0,
      lastPrice: last,
      openPrice: open,
      high24h: num(t.h),
      low24h: num(t.l),
      changePercent24h: changePercent,
      baseVolume24h: num(t.v) * c.multiplier,
      quoteVolume24h: quoteVolume,
      tickSize: c.tickSize,
      contractMultiplier: c.multiplier,
    };
    const existing = bestByBase.get(c.base);
    if (!existing || existing.quoteVolume24h < summary.quoteVolume24h) {
      bestByBase.set(c.base, summary);
    }
  }

  const ranked = [...bestByBase.values()]
    .sort((a, b) => b.quoteVolume24h - a.quoteVolume24h)
    .slice(0, TOP_N)
    .map((m, i) => ({ ...m, rank: i + 1 }));

  return { market, updatedAt: Date.now(), totalTradable: bestByBase.size, items: ranked };
}

export async function getTopMarkets(market: MarketType): Promise<MarketsResponse> {
  return marketsCache.getOrLoad(market, async () => ({
    value: await buildMarkets(market),
    ttlMs: TICKER_TTL,
  }));
}

export async function findMarket(market: MarketType, symbol: string): Promise<MarketSummary | null> {
  const { items } = await getTopMarkets(market);
  return items.find((m) => m.symbol === symbol) ?? null;
}
