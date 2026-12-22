import type { Metadata } from "next";
import { FavoritesView } from "@/components/favorites/FavoritesView";

export const metadata: Metadata = { title: "علاقه‌مندی‌ها — Toobit TA" };

export default function FavoritesPage() {
  return <FavoritesView />;
}
