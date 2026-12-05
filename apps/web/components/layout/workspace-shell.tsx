"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";

import { setCitationNavigator } from "@/components/chat/citation-pill";
import { AppSidebar } from "@/components/layout/app-sidebar";
import { useAppShortcuts } from "@/components/search/shortcuts";
import { FullPageError, FullPageLoader } from "@/components/layout/full-page-state";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { NotificationsBell } from "@/components/notifications/notifications-bell";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { SourceViewer } from "@/components/viewer/source-viewer";
import { WorkspaceProvider } from "@/components/workspace/workspace-context";
import { usePages } from "@/hooks/use-pages";
import { useWorkspaceEvents } from "@/hooks/use-workspace-events";
import { useWorkspace } from "@/hooks/use-workspaces";
import { ApiError } from "@/lib/api";
import { useWorkspaceStore } from "@/stores/workspace-store";

export function WorkspaceShell({ workspaceId, children }: { workspaceId: string; children: ReactNode }) {
  const workspace = useWorkspace(workspaceId);
  const setLast = useWorkspaceStore((s) => s.setLastWorkspaceId);
  const router = useRouter();
  useEffect(() => {
    setCitationNavigator((href) => router.push(href));
    return () => setCitationNavigator(null);
  }, [router]);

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
          <TopBar workspaceId={workspace.data.id} name={workspace.data.name} />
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

const PAGE_NAMES: [suffix: string, label: string][] = [
  ["/pages", "Page"],
  ["/settings/members", "Members"],
  ["/settings/billing", "Billing"],
  ["/settings", "Settings"],
  ["/account", "Account"],
  ["/sources", "Sources"],
  ["/chat", "Chat"],
  ["/research", "Research"],
  ["/studio", "Studio"],
  ["/analytics", "Analytics"],
  ["/evals", "Evals"],
];

/** "Workspace › Page" in the top bar; the workspace name links back to the workspace home. */
function WorkspaceBreadcrumb({ workspaceId, name }: { workspaceId: string; name: string }) {
  const pathname = usePathname();
  const rest = pathname.slice(`/w/${workspaceId}`.length);
  const pages = usePages(workspaceId);
  const pageId = /^\/pages\/([0-9a-f-]{36})/.exec(rest)?.[1];
  const pageTitle = pageId ? pages.data?.find((p) => p.id === pageId)?.title : undefined;
  const page = pageId
    ? pageTitle === undefined
      ? "Page"
      : pageTitle.trim() || "Untitled"
    : PAGE_NAMES.find(([suffix]) => rest === suffix || rest.startsWith(`${suffix}/`))?.[1];
  return (
    <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-sm">
      {page ? (
        <>
          <Link href={`/w/${workspaceId}`} className="text-muted-foreground hover:text-foreground hidden truncate transition-colors sm:inline">
            {name}
          </Link>
          <ChevronRight className="text-muted-foreground hidden size-3.5 shrink-0 sm:block" aria-hidden />
          <span className="truncate font-medium" aria-current="page">
            {page}
          </span>
        </>
      ) : (
        <span className="truncate font-medium" aria-current="page">
          {name}
        </span>
      )}
    </nav>
  );
}

/** The sticky bar above every workspace page: sidebar toggle, breadcrumb, search, theme. */
function TopBar({ workspaceId, name }: { workspaceId: string; name: string }) {
  const { searchButton, dialogs } = useAppShortcuts();
  return (
    <header className="no-print bg-background/80 sticky top-0 z-10 flex h-12 items-center gap-2 border-b px-3 backdrop-blur">
      <SidebarTrigger aria-label="Toggle sidebar" />
      <Separator orientation="vertical" className="mr-1 h-4 data-vertical:self-center" />
      <WorkspaceBreadcrumb workspaceId={workspaceId} name={name} />
      <div className="ml-auto flex items-center gap-2">
        {searchButton}
        <NotificationsBell workspaceId={workspaceId} />
        <ThemeToggle />
      </div>
      {dialogs}
    </header>
  );
}
