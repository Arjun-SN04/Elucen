"use client";

import { PageView } from "@/components/pages/page-view";

/** The route's client entry. AI features plug into the page view here. */
export function PageScreen({ pageId }: { pageId: string }) {
  return <PageView pageId={pageId} />;
}
