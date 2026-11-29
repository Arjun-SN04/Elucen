import type { Metadata } from "next";

import { SourceDetail } from "@/components/sources/source-detail";

export const metadata: Metadata = { title: "Source · Elucen" };

export default async function Page({ params }: { params: Promise<{ sourceId: string }> }) {
  const { sourceId } = await params;
  return <SourceDetail sourceId={sourceId} />;
}
