import type { Metadata } from "next";

import { PageScreen } from "@/components/pages/page-screen";

export const metadata: Metadata = { title: "Page · Elucen" };

export default async function Page({ params }: { params: Promise<{ pageId: string }> }) {
  const { pageId } = await params;
  return <PageScreen pageId={pageId} />;
}
