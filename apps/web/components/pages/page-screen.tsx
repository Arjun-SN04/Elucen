"use client";

import { usePageAiAddons } from "@/components/editor/page-ai";
import { PageView } from "@/components/pages/page-view";
import { useCurrentWorkspace } from "@/components/workspace/workspace-context";
import { atLeast } from "@/lib/roles";

/** The route's client entry: the page view with its AI tools. */
export function PageScreen({ pageId }: { pageId: string }) {
  const workspace = useCurrentWorkspace();
  const addons = usePageAiAddons(workspace.id, pageId, atLeast(workspace.role, "editor"));
  return <PageView key={pageId} pageId={pageId} addons={addons} />;
}
