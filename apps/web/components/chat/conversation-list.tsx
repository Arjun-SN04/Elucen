"use client";

import { MessageSquarePlus, MoreHorizontal, Pencil, Search, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  useConversations,
  useDeleteConversation,
  useUpdateConversation,
  type Conversation,
} from "@/hooks/use-chat";
import { cn } from "@/lib/utils";

function RenameInput({
  workspaceId,
  conversation,
  onDone,
}: {
  workspaceId: string;
  conversation: Conversation;
  onDone: () => void;
}) {
  const update = useUpdateConversation(workspaceId, conversation.id);
  const [title, setTitle] = useState(conversation.title);
  function save() {
    const next = title.trim();
    if (next && next !== conversation.title) {
      update.mutate({ title: next }, { onError: (error) => toast.error(error.message) });
    }
    onDone();
  }
  return (
    <Input
      autoFocus
      value={title}
      aria-label="Conversation title"
      className="h-8"
      maxLength={200}
      onChange={(e) => setTitle(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === "Enter") save();
        if (e.key === "Escape") onDone();
      }}
    />
  );
}

export function ConversationList({ workspaceId, activeId }: { workspaceId: string; activeId?: string }) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setQuery(search), 250);
    return () => clearTimeout(t);
  }, [search]);
  const conversations = useConversations(workspaceId, query);
  const remove = useDeleteConversation(workspaceId);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<Conversation | null>(null);
  const items = conversations.data?.pages.flatMap((p) => p.items) ?? [];
  const base = `/w/${workspaceId}/chat`;

  return (
    <nav className="flex min-h-0 flex-1 flex-col" aria-label="Conversations">
      <div className="p-3">
        <Button asChild variant="outline" className="w-full justify-start">
          <Link href={base}>
            <MessageSquarePlus className="size-4" aria-hidden /> New chat
          </Link>
        </Button>
        <div className="relative mt-2">
          <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2" aria-hidden />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setSearch("")}
            placeholder="Search chats"
            aria-label="Search conversations"
            maxLength={200}
            className="h-8 pr-7 pl-8 text-sm"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch("")}
              className="text-muted-foreground hover:text-foreground absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5"
              aria-label="Clear search"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {conversations.isPending ? (
          <div className="grid gap-1.5 px-1">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-8 w-full" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <p className="text-muted-foreground px-2 py-1 text-sm">
            {query.trim() ? `No chats match "${query.trim()}".` : "Your conversations appear here."}
          </p>
        ) : (
          <ul className="grid grid-cols-[minmax(0,1fr)] gap-0.5">
            {items.map((c) => (
              <li key={c.id} className="group relative min-w-0">
                {renaming === c.id ? (
                  <RenameInput workspaceId={workspaceId} conversation={c} onDone={() => setRenaming(null)} />
                ) : (
                  <>
                    <Link
                      href={`${base}/${c.id}`}
                      aria-current={c.id === activeId ? "page" : undefined}
                      className={cn(
                        "hover:bg-muted block truncate rounded-md py-1.5 pr-8 pl-2.5 text-sm",
                        c.id === activeId && "bg-muted font-medium",
                      )}
                    >
                      {c.title}
                    </Link>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="absolute top-1/2 right-1 size-6 -translate-y-1/2 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100"
                          aria-label={`Actions for ${c.title}`}
                        >
                          <MoreHorizontal className="size-3.5" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onSelect={() => setRenaming(c.id)}>
                          <Pencil className="size-4" /> Rename
                        </DropdownMenuItem>
                        <DropdownMenuItem variant="destructive" onSelect={() => setToDelete(c)}>
                          <Trash2 className="size-4" /> Delete
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
        {conversations.hasNextPage && (
          <Button
            variant="ghost"
            size="sm"
            className="mt-1 w-full"
            disabled={conversations.isFetchingNextPage}
            onClick={() => void conversations.fetchNextPage()}
          >
            {conversations.isFetchingNextPage ? "Loading…" : "Show more"}
          </Button>
        )}
      </div>

      <AlertDialog open={!!toDelete} onOpenChange={(open) => !open && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this conversation?</AlertDialogTitle>
            <AlertDialogDescription>&ldquo;{toDelete?.title}&rdquo; and its answers will be deleted.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (!toDelete) return;
                const id = toDelete.id;
                remove.mutate(id, {
                  onSuccess: () => {
                    if (id === activeId) router.push(base);
                  },
                  onError: (error) => toast.error(error.message),
                });
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </nav>
  );
}
