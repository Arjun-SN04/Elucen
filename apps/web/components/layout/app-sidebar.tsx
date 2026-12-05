"use client";

import {
  BarChart3,
  FlaskConical,
  GraduationCap,
  Home,
  Library,
  MessageSquare,
  Settings,
  Telescope,
  Users,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { LogoMark } from "@/components/brand/logo";
import { UserMenu } from "@/components/layout/user-menu";
import { SidebarPages } from "@/components/pages/sidebar-pages";
import { WorkspaceSwitcher } from "@/components/layout/workspace-switcher";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
} from "@/components/ui/sidebar";
import { useCurrentWorkspace } from "@/components/workspace/workspace-context";
import { atLeast } from "@/lib/roles";

export function AppSidebar() {
  const workspace = useCurrentWorkspace();
  const pathname = usePathname();
  const base = `/w/${workspace.id}`;
  const items = [
    { href: base, label: "Home", icon: Home, exact: true },
    { href: `${base}/chat`, label: "Chat", icon: MessageSquare, exact: false },
    { href: `${base}/sources`, label: "Sources", icon: Library, exact: false },
    { href: `${base}/research`, label: "Research", icon: Telescope, exact: false },
    { href: `${base}/studio`, label: "Studio", icon: GraduationCap, exact: false },
    ...(atLeast(workspace.role, "admin")
      ? [
          { href: `${base}/analytics`, label: "Analytics", icon: BarChart3, exact: false },
          { href: `${base}/evals`, label: "Evals", icon: FlaskConical, exact: false },
        ]
      : []),
    { href: `${base}/settings/members`, label: "Members", icon: Users, exact: false },
    { href: `${base}/settings`, label: "Settings", icon: Settings, exact: true },
  ];

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton asChild tooltip="Elucen home" className="h-11 hover:bg-transparent active:bg-transparent group-data-[collapsible=icon]:p-0.5!">
              <Link href="/" aria-label="Elucen home">
                {/* size-7! beats the menu button's [&_svg]:size-4; the ring keeps the dark tile visible in dark mode. */}
                <LogoMark className="size-7! rounded-[9px] dark:ring-1 dark:ring-white/25" />
                <span className="text-base font-semibold tracking-tight">Elucen</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
        <WorkspaceSwitcher />
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {items.map((item) => {
                const active = item.exact ? pathname === item.href : pathname.startsWith(item.href);
                return (
                  <SidebarMenuItem key={item.href}>
                    <SidebarMenuButton asChild isActive={active} tooltip={item.label}>
                      <Link href={item.href} aria-current={active ? "page" : undefined}>
                        <item.icon aria-hidden />
                        <span>{item.label}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        <SidebarPages />
      </SidebarContent>
      <SidebarFooter>
        <UserMenu />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
