import type { Metadata } from "next";

import { RunView } from "@/components/research/run-view";

export const metadata: Metadata = { title: "Research run · Elucen" };

export default async function Page({ params }: { params: Promise<{ runId: string }> }) {
  const { runId } = await params;
  return <RunView runId={runId} />;
}
