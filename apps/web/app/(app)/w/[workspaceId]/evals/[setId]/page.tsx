import type { Metadata } from "next";

import { EvalSetView } from "@/components/insights/eval-set-view";

export const metadata: Metadata = { title: "Eval set · Elucen" };

export default async function Page({ params }: { params: Promise<{ setId: string }> }) {
  const { setId } = await params;
  return <EvalSetView setId={setId} />;
}
