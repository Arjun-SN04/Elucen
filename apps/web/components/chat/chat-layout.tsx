"use client";

import { MessagesSquare } from "lucide-react";
import { useState, type ReactNode } from "react";

import { ConversationList } from "@/components/chat/conversation-list";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { useCurrentWorkspace } from "@/components/workspace/workspace-context";

/** Conversation list beside the chat; the list becomes a drawer on small screens. */
export function ChatLayout({ activeId, children }: { activeId?: string; children: ReactNode }) {
  const workspace = useCurrentWorkspace();
  const [open, setOpen] = useState(false);
  return (
    <div className="flex h-[calc(100svh-3rem)] min-h-0">
      <aside className="hidden w-64 shrink-0 flex-col border-r md:flex">
        <ConversationList workspaceId={workspace.id} activeId={activeId} />
      </aside>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="left" className="flex w-72 flex-col p-0" onClick={(e) => (e.target as HTMLElement).closest("a") && setOpen(false)}>
          <SheetTitle className="sr-only">Conversations</SheetTitle>
          <ConversationList workspaceId={workspace.id} activeId={activeId} />
        </SheetContent>
      </Sheet>
      <div className="relative flex min-w-0 flex-1 flex-col">
        <Button
          variant="ghost"
          size="icon"
          className="absolute top-2 left-2 z-10 md:hidden"
          aria-label="Show conversations"
          onClick={() => setOpen(true)}
        >
          <MessagesSquare className="size-4" />
        </Button>
        {children}
      </div>
    </div>
  );
}
