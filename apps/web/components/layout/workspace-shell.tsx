"use client";

import Link from "next/link";
import { useEffect, type ReactNode } from "react";

import { AppSidebar } from "@/components/layout/app-sidebar";
import { FullPageError, FullPageLoader } from "@/components/layout/full-page-state";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { SourceViewer } from "@/components/viewer/source-viewer";
import { WorkspaceProvider } from "@/components/workspace/workspace-context";
import { useWorkspaceEvents } from "@/hooks/use-workspace-events";
import { useWorkspace } from "@/hooks/use-workspaces";
import { ApiError } from "@/lib/api";
import { useWorkspaceStore } from "@/stores/workspace-store";

export function WorkspaceShell({ workspaceId, children }: { workspaceId: string; children: ReactNode }) {
  const workspace = useWorkspace(workspaceId);
  const setLast = useWorkspaceStore((s) => s.setLastWorkspaceId);

  useEffect(() => {
    if (workspace.data) setLast(workspace.data.id);
  }, [workspace.data, setLast]);

  if (workspace.isPending) return <FullPageLoader label="Loading workspace…" />;
  if (workspace.error) {
    const notFound = workspace.error instanceof ApiError && workspace.error.status === 404;
    return (
      <FullPageError
        title={notFound ? "Workspace not found" : "Couldn't load this workspace"}
        description={
          notFound ? "It may have been deleted, or you no longer have access to it." : undefined
        }
        onRetry={notFound ? undefined : () => void workspace.refetch()}
        action={
          <Button asChild>
            <Link href="/app" onClick={() => setLast(null)}>
              Go to my workspace
            </Link>
          </Button>
        }
      />
    );
  }

  return (
    <WorkspaceProvider workspace={workspace.data}>
      <WorkspaceEvents workspaceId={workspace.data.id} />
      <SidebarProvider>
        <AppSidebar />
        <SidebarInset>
          <header className="bg-background/80 sticky top-0 z-10 flex h-12 items-center gap-2 border-b px-3 backdrop-blur">
            <SidebarTrigger aria-label="Toggle sidebar" />
            <Separator orientation="vertical" className="mr-1 h-4" />
            <span className="truncate text-sm font-medium">{workspace.data.name}</span>
            <div className="ml-auto">
              <ThemeToggle />
            </div>
          </header>
          <div className="flex-1">{children}</div>
        </SidebarInset>
      </SidebarProvider>
      <SourceViewer />
    </WorkspaceProvider>
  );
}

/** Live source progress for the whole workspace (rendered only once the workspace loaded). */
function WorkspaceEvents({ workspaceId }: { workspaceId: string }) {
  useWorkspaceEvents(workspaceId);
  return null;
}
