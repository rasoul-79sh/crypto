import { notFound } from "next/navigation";
import { Dashboard } from "@/components/dashboard/Dashboard";
import { getTopMarkets } from "@/lib/toobit/markets";
import { isMarketType, isTimeframe, type MarketsResponse, type MarketType } from "@/lib/types";

/** Coins that are already in the first HTML, so prices show before any script has run. */
const FIRST_COINS = 40;
const MAX_WAIT_MS = 2_500;

/** null when Toobit is slow or unavailable: the page then loads the list by itself, as before. */
async function firstCoins(market: MarketType): Promise<MarketsResponse | null> {
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), MAX_WAIT_MS));
  const list = getTopMarkets(market)
    .then((r) => ({ ...r, items: r.items.slice(0, FIRST_COINS) }))
    .catch(() => null);
  return Promise.race([list, timeout]);
}

export default async function MarketPage({
  params,
  searchParams,
}: {
  params: Promise<{ market: string }>;
  searchParams: Promise<{ tf?: string }>;
}) {
  const { market } = await params;
  const { tf } = await searchParams;
  if (!isMarketType(market)) notFound();
  const initial = await firstCoins(market);
  // `key` remounts the dashboard so spot and futures never share state.
  return <Dashboard key={market} market={market} initialTimeframe={isTimeframe(tf) ? tf : "4h"} initial={initial} />;
}
