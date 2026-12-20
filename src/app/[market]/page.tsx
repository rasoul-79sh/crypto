import { notFound } from "next/navigation";
import { Dashboard } from "@/components/dashboard/Dashboard";
import { isMarketType, isTimeframe } from "@/lib/types";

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
  // `key` remounts the dashboard so spot and futures never share state.
  return <Dashboard key={market} market={market} initialTimeframe={isTimeframe(tf) ? tf : "4h"} />;
}
