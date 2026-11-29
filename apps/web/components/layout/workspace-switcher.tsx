"use client";

import { Check, ChevronsUpDown, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";
import { Skeleton } from "@/components/ui/skeleton";
import { CreateWorkspaceDialog } from "@/components/workspace/create-workspace-dialog";
import { useCurrentWorkspace } from "@/components/workspace/workspace-context";
import { useWorkspaces } from "@/hooks/use-workspaces";
import type { Schemas } from "@/lib/api";
import { ROLE_LABELS } from "@/lib/roles";
import { workspaceIcon } from "@/lib/workspace-icons";

export function WorkspaceIcon({ workspace, className }: { workspace: Pick<Schemas["WorkspaceOut"], "name" | "icon">; className?: string }) {
  const Icon = workspaceIcon(workspace.icon);
  return (
    <span
      className={`from-primary to-primary/75 text-primary-foreground flex shrink-0 items-center justify-center rounded-md bg-linear-to-br text-xs font-semibold shadow-sm ${className ?? "size-7"}`}
      aria-hidden
    >
      {Icon ? <Icon className="size-[55%]" /> : workspace.name.slice(0, 1).toUpperCase()}
    </span>
  );
}

export interface WorkspaceSwitcherViewProps {
  current: Schemas["WorkspaceOut"];
  workspaces: Schemas["WorkspaceOut"][] | undefined;
  onSelect: (id: string) => void;
  onCreate: () => void;
}

/** Presentational switcher (no data fetching) — easy to test. */
export function WorkspaceSwitcherView({ current, workspaces, onSelect, onCreate }: WorkspaceSwitcherViewProps) {
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton size="lg" aria-label={`Current workspace: ${current.name}. Switch workspace`}>
              <WorkspaceIcon workspace={current} />
              <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-medium">{current.name}</span>
                <span className="text-muted-foreground truncate text-xs">{ROLE_LABELS[current.role]}</span>
              </div>
              <ChevronsUpDown className="ml-auto size-4" aria-hidden />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-64">
            <DropdownMenuLabel className="text-muted-foreground text-xs">Workspaces</DropdownMenuLabel>
            {workspaces === undefined ? (
              <div className="grid gap-1 p-1">
                <Skeleton className="h-7 w-full" />
                <Skeleton className="h-7 w-full" />
              </div>
            ) : (
              workspaces.map((ws) => (
                <DropdownMenuItem key={ws.id} onSelect={() => onSelect(ws.id)}>
                  <WorkspaceIcon workspace={ws} className="size-5" />
                  <span className="truncate">{ws.name}</span>
                  {ws.id === current.id && <Check className="ml-auto size-4" aria-label="Current workspace" />}
                </DropdownMenuItem>
              ))
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={onCreate}>
              <Plus className="size-4" aria-hidden /> Create workspace
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

export function WorkspaceSwitcher() {
  const current = useCurrentWorkspace();
  const { data } = useWorkspaces();
  const router = useRouter();
  const [creating, setCreating] = useState(false);

  return (
    <>
      <WorkspaceSwitcherView
        current={current}
        workspaces={data}
        onSelect={(id) => router.push(`/w/${id}`)}
        onCreate={() => setCreating(true)}
      />
      <CreateWorkspaceDialog
        open={creating}
        onOpenChange={setCreating}
        onCreated={(ws) => router.push(`/w/${ws.id}`)}
      />
    </>
  );
}
