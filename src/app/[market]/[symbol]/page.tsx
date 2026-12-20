import { notFound } from "next/navigation";
import { CoinView } from "@/components/coin/CoinView";
import { isMarketType, isTimeframe } from "@/lib/types";

export default async function CoinPage({
  params,
  searchParams,
}: {
  params: Promise<{ market: string; symbol: string }>;
  searchParams: Promise<{ tf?: string }>;
}) {
  const { market, symbol } = await params;
  const { tf } = await searchParams;
  if (!isMarketType(market)) notFound();
  const sym = decodeURIComponent(symbol).toUpperCase();
  if (!/^[A-Z0-9-]{2,40}$/.test(sym)) notFound();
  return (
    <CoinView
      key={`${market}:${sym}`}
      market={market}
      symbol={sym}
      initialTimeframe={isTimeframe(tf) ? tf : "4h"}
    />
  );
}
