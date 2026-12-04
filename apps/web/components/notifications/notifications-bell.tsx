"use client";

import { AtSign, Bell, CheckCheck, MessageSquare, Reply } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { UserAvatar } from "@/components/layout/user-avatar";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { useMarkRead, useNotifications, useUnreadCount, type AppNotification } from "@/hooks/use-notifications";
import { timeAgo } from "@/lib/time";
import { cn } from "@/lib/utils";

const VERB: Record<AppNotification["kind"], { text: string; icon: typeof Bell }> = {
  comment: { text: "commented on", icon: MessageSquare },
  reply: { text: "replied in", icon: Reply },
  mention: { text: "mentioned you in", icon: AtSign },
};

/** The bell in the top bar: comments, replies and mentions, with an unread count. */
export function NotificationsBell({ workspaceId }: { workspaceId: string }) {
  const [open, setOpen] = useState(false);
  const unread = useUnreadCount(workspaceId);
  const list = useNotifications(workspaceId, open);
  const markRead = useMarkRead(workspaceId);
  const router = useRouter();
  const count = unread.data ?? 0;

  function openItem(n: AppNotification) {
    if (!n.read_at) markRead.mutate([n.id]);
    setOpen(false);
    const thread = typeof n.data.thread_id === "string" ? `?comment=${encodeURIComponent(n.data.thread_id)}` : "";
    if (n.page_id) router.push(`/w/${workspaceId}/pages/${n.page_id}${thread}`);
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon-sm" className="relative" aria-label={count ? `Notifications, ${count} unread` : "Notifications"}>
          <Bell className="size-4" />
          {count > 0 && (
            <span className="bg-primary text-primary-foreground absolute -top-0.5 -right-0.5 grid h-4 min-w-4 place-items-center rounded-full px-1 text-[10px] leading-none font-semibold">
              {count > 9 ? "9+" : count}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-96 p-0">
        <div className="flex items-center justify-between border-b px-4 py-2.5">
          <p className="text-sm font-medium">Notifications</p>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 text-xs"
            disabled={count === 0 || markRead.isPending}
            onClick={() => markRead.mutate(null)}
          >
            <CheckCheck className="size-3.5" /> Mark all read
          </Button>
        </div>
        <div className="max-h-[26rem] overflow-y-auto">
          {list.isPending ? (
            <div className="grid gap-3 p-4">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : (list.data ?? []).length === 0 ? (
            <div className="text-muted-foreground grid place-items-center gap-2 px-6 py-10 text-center text-sm">
              <Bell className="size-6 opacity-50" />
              <p>No notifications yet.</p>
              <p className="text-xs">You&apos;ll hear about comments on your pages, replies and @mentions here.</p>
            </div>
          ) : (
            <ul className="divide-y">
              {(list.data ?? []).map((n) => {
                const verb = VERB[n.kind];
                const who = n.actor?.name || n.actor?.email || "Someone";
                return (
                  <li key={n.id}>
                    <button
                      type="button"
                      onClick={() => openItem(n)}
                      className={cn("hover:bg-muted/60 flex w-full gap-3 px-4 py-3 text-left transition-colors", !n.read_at && "bg-primary/[0.04]")}
                    >
                      <span className="relative shrink-0">
                        <UserAvatar name={n.actor?.name} email={n.actor?.email} image={n.actor?.image} className="size-8 rounded-full" />
                        <span className="bg-background absolute -right-1 -bottom-1 grid size-4 place-items-center rounded-full border">
                          <verb.icon className="size-2.5" />
                        </span>
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm leading-snug">
                          <span className="font-medium">{who}</span> {verb.text}{" "}
                          <span className="font-medium">{String(n.data.page_title ?? "a page")}</span>
                        </span>
                        {typeof n.data.snippet === "string" && (
                          <span className="text-muted-foreground mt-0.5 line-clamp-2 block text-xs">{n.data.snippet}</span>
                        )}
                        <span className="text-muted-foreground mt-1 block text-[11px]">{timeAgo(n.created_at)}</span>
                      </span>
                      {!n.read_at && <span className="bg-primary mt-1.5 size-2 shrink-0 rounded-full" aria-label="Unread" />}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
