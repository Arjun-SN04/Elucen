"use client";

import { useQueryClient } from "@tanstack/react-query";
import { ChevronsUpDown, CircleHelp, Globe, LogOut, UserRound } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { UserAvatar } from "@/components/layout/user-avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";
import { clearApiToken } from "@/lib/api";
import { useCurrentWorkspace } from "@/components/workspace/workspace-context";
import { signOut, useSession } from "@/lib/auth-client";
import { useWorkspaceStore } from "@/stores/workspace-store";

export function UserMenu() {
  const { data: session } = useSession();
  const router = useRouter();
  const queryClient = useQueryClient();
  const setLast = useWorkspaceStore((s) => s.setLastWorkspaceId);
  const user = session?.user;
  const workspace = useCurrentWorkspace();

  async function handleSignOut() {
    await signOut();
    clearApiToken();
    queryClient.clear();
    setLast(null);
    router.replace("/");
    router.refresh();
  }

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton size="lg" aria-label="Account menu">
              <UserAvatar name={user?.name} email={user?.email} image={user?.image} className="size-7" />
              <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-medium">{user?.name ?? ""}</span>
                <span className="text-muted-foreground truncate text-xs">{user?.email ?? ""}</span>
              </div>
              <ChevronsUpDown className="ml-auto size-4" aria-hidden />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" className="w-56">
            <DropdownMenuLabel className="truncate">{user?.email}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link href={`/w/${workspace.id}/account`}>
                <UserRound className="size-4" aria-hidden /> Account settings
              </Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link href="/">
                <Globe className="size-4" aria-hidden /> Elucen home page
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link href="/#faq">
                <CircleHelp className="size-4" aria-hidden /> Help and FAQ
              </Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => void handleSignOut()}>
              <LogOut className="size-4" aria-hidden /> Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
