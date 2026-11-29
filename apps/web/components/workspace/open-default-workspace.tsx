"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { FullPageError, FullPageLoader } from "@/components/layout/full-page-state";
import { useMe, useWorkspaces } from "@/hooks/use-workspaces";
import { useWorkspaceStore } from "@/stores/workspace-store";

export function OpenDefaultWorkspace() {
  const router = useRouter();
  const me = useMe(); // first call also creates the personal workspace
  const workspaces = useWorkspaces();
  const lastWorkspaceId = useWorkspaceStore((s) => s.lastWorkspaceId);

  useEffect(() => {
    if (!me.data || !workspaces.data) return;
    const target =
      lastWorkspaceId && workspaces.data.some((w) => w.id === lastWorkspaceId)
        ? lastWorkspaceId
        : me.data.default_workspace_id;
    router.replace(`/w/${target}`);
  }, [me.data, workspaces.data, lastWorkspaceId, router]);

  if (me.error || workspaces.error) {
    return <FullPageError title="Couldn't load your workspace" onRetry={() => void me.refetch()} />;
  }
  return <FullPageLoader label="Opening your workspace…" />;
}
