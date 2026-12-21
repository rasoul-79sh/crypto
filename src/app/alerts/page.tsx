import type { Metadata } from "next";
import { AlertsView } from "@/components/alerts/AlertsView";

export const metadata: Metadata = { title: "هشدارهای قیمت گروه — Toobit TA" };

export default function AlertsPage() {
  return <AlertsView />;
}
