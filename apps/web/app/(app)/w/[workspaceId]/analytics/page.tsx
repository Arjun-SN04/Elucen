import type { Metadata } from "next";

import { AnalyticsView } from "@/components/insights/analytics-view";

export const metadata: Metadata = { title: "Analytics · Elucen" };

export default function Page() {
  return <AnalyticsView />;
}
