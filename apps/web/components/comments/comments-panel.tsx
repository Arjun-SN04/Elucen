"use client";

import type { Editor } from "@tiptap/react";
import { Check, MessageSquare, MoreHorizontal, Pencil, RotateCcw, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { MentionTextarea, mentionedIds, type Mentionable } from "@/components/comments/mention-textarea";
import { UserAvatar } from "@/components/layout/user-avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import {
  toThreads,
  useComments,
  useCreateComment,
  useDeleteComment,
  useResolveComment,
  useUpdateComment,
  type PageComment,
  type Thread,
} from "@/hooks/use-comments";
import { useMembers } from "@/hooks/use-workspaces";
import { addCommentMark, anchoredThreads, removeCommentMark, scrollToThread } from "@/lib/comment-marks";
import { timeAgo } from "@/lib/time";
import { cn } from "@/lib/utils";

/** A new thread on selected text, waiting for its first comment. */
export interface PendingThread {
  threadId: string;
  quote: string;
}

function useMentionables(workspaceId: string, userId: string): Mentionable[] {
  const members = useMembers(workspaceId);
  return useMemo(
    () =>
      (members.data?.pages ?? [])
        .flatMap((p) => p.items)
        .filter((m) => m.user_id !== userId)
        .map((m) => ({ id: m.user_id, name: m.name || m.email.split("@")[0]!, email: m.email, image: m.image })),
    [members.data, userId],
  );
}

/** Comment text with @mentions highlighted. */
function Body({ text, people }: { text: string; people: Mentionable[] }) {
  const names = people.map((p) => p.name).filter(Boolean).sort((a, b) => b.length - a.length);
  if (!names.length) return <p className="text-sm break-words whitespace-pre-wrap">{text}</p>;
  const pattern = new RegExp(`(@(?:${names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")}))`, "g");
  return (
    <p className="text-sm break-words whitespace-pre-wrap">
      {text.split(pattern).map((part, i) =>
        i % 2 === 1 ? (
          <span key={i} className="text-primary bg-primary/10 rounded px-0.5 font-medium">
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </p>
  );
}

function CommentItem({
  comment,
  people,
  mine,
  canDelete,
  onEdit,
  onDelete,
}: {
  comment: PageComment;
  people: Mentionable[];
  mine: boolean;
  canDelete: boolean;
  onEdit: (body: string) => Promise<unknown>;
  onDelete: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(comment.body);
  const who = comment.author.name || comment.author.email || "Someone";
  return (
    <div className="group/comment flex gap-2.5">
      <UserAvatar name={comment.author.name} email={comment.author.email} image={comment.author.image} className="mt-0.5 size-6 rounded-full text-[10px]" />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-1.5">
          <span className="truncate text-sm font-medium">{who}</span>
          <span className="text-muted-foreground shrink-0 text-[11px]">
            {timeAgo(comment.created_at)}
            {comment.edited_at && " · edited"}
          </span>
          {(mine || canDelete) && !editing && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="text-muted-foreground hover:text-foreground ml-auto opacity-0 group-hover/comment:opacity-100 focus:opacity-100"
                  aria-label="Comment actions"
                >
                  <MoreHorizontal className="size-4" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {mine && (
                  <DropdownMenuItem onSelect={() => setEditing(true)}>
                    <Pencil className="size-4" /> Edit
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem variant="destructive" onSelect={onDelete}>
                  <Trash2 className="size-4" /> Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
        {editing ? (
          <div className="mt-1 grid gap-1.5">
            <MentionTextarea
              value={draft}
              onChange={setDraft}
              people={people}
              autoFocus
              onSubmit={() => void onEdit(draft.trim()).then(() => setEditing(false))}
            />
            <div className="flex justify-end gap-1.5">
              <Button size="sm" variant="ghost" className="h-7" onClick={() => setEditing(false)}>
                Cancel
              </Button>
              <Button size="sm" className="h-7" disabled={!draft.trim()} onClick={() => void onEdit(draft.trim()).then(() => setEditing(false))}>
                Save
              </Button>
            </div>
          </div>
        ) : (
          <Body text={comment.body} people={people} />
        )}
      </div>
    </div>
  );
}

function ThreadCard({
  thread,
  active,
  anchored,
  people,
  userId,
  isAdmin,
  onSelect,
  onReply,
  onEdit,
  onDelete,
  onResolve,
}: {
  thread: Thread;
  active: boolean;
  anchored: boolean;
  people: Mentionable[];
  userId: string;
  isAdmin: boolean;
  onSelect: () => void;
  onReply: (body: string) => Promise<unknown>;
  onEdit: (id: string, body: string) => Promise<unknown>;
  onDelete: (comment: PageComment) => void;
  onResolve: (resolved: boolean) => void;
}) {
  const [reply, setReply] = useState("");
  const [sending, setSending] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const resolved = Boolean(thread.root.resolved_at);

  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [active]);

  async function send() {
    if (!reply.trim()) return;
    setSending(true);
    try {
      await onReply(reply.trim());
      setReply("");
    } finally {
      setSending(false);
    }
  }

  return (
    <div
      ref={ref}
      onClick={onSelect}
      className={cn(
        "bg-card rounded-lg border p-3 transition-shadow",
        active ? "ring-primary/40 shadow-sm ring-2" : "hover:shadow-xs",
        resolved && "opacity-75",
      )}
    >
      <div className="mb-2 flex items-start gap-2">
        {thread.root.anchor ? (
          <blockquote
            className={cn(
              "text-muted-foreground min-w-0 flex-1 border-l-2 pl-2 text-xs italic",
              anchored ? "border-amber-400" : "border-border line-through",
            )}
            title={anchored ? "Show in the page" : "The commented text was removed"}
          >
            <span className="line-clamp-2">{thread.root.quote || "Selected text"}</span>
          </blockquote>
        ) : (
          <span className="text-muted-foreground flex-1 text-xs">On this page</span>
        )}
        <Button
          variant="ghost"
          size="icon-sm"
          className="size-6 shrink-0"
          aria-label={resolved ? "Reopen thread" : "Resolve thread"}
          title={resolved ? "Reopen" : "Resolve"}
          onClick={(e) => {
            e.stopPropagation();
            onResolve(!resolved);
          }}
        >
          {resolved ? <RotateCcw className="size-3.5" /> : <Check className="size-3.5" />}
        </Button>
      </div>
      <div className="grid gap-3">
        {[thread.root, ...thread.replies].map((c) => (
          <CommentItem
            key={c.id}
            comment={c}
            people={people}
            mine={c.author.id === userId}
            canDelete={c.author.id === userId || isAdmin}
            onEdit={(body) => onEdit(c.id, body)}
            onDelete={() => onDelete(c)}
          />
        ))}
      </div>
      {(active || reply) && !resolved && (
        <div className="mt-3" onClick={(e) => e.stopPropagation()}>
          <MentionTextarea value={reply} onChange={setReply} onSubmit={() => void send()} people={people} placeholder="Reply… (@ to mention)" disabled={sending} />
        </div>
      )}
    </div>
  );
}

/** The comments side panel: threads on text and on the page, replies, @mentions and resolving. */
export function CommentsPanel({
  workspaceId,
  pageId,
  userId,
  isAdmin,
  editor,
  canAnchor,
  activeThread,
  onActiveThread,
  pending,
  onPendingDone,
  onClose,
}: {
  workspaceId: string;
  pageId: string;
  userId: string;
  isAdmin: boolean;
  editor: Editor | null;
  canAnchor: boolean;
  activeThread: string | null;
  onActiveThread: (threadId: string | null) => void;
  pending: PendingThread | null;
  onPendingDone: () => void;
  onClose: () => void;
}) {
  const comments = useComments(workspaceId, pageId);
  const create = useCreateComment(workspaceId, pageId);
  const update = useUpdateComment(workspaceId, pageId);
  const remove = useDeleteComment(workspaceId, pageId);
  const resolve = useResolveComment(workspaceId, pageId);
  const people = useMentionables(workspaceId, userId);
  const [tab, setTab] = useState<"open" | "resolved">("open");
  const [draft, setDraft] = useState("");
  const [, setTick] = useState(0);

  // Re-check which threads still have text in the page as the document changes.
  useEffect(() => {
    if (!editor) return;
    const bump = () => setTick((t) => t + 1);
    editor.on("update", bump);
    return () => {
      editor.off("update", bump);
    };
  }, [editor]);

  const threads = toThreads(comments.data ?? []);
  const anchored = editor ? anchoredThreads(editor) : new Set<string>();
  const open = threads.filter((t) => !t.root.resolved_at);
  const resolvedThreads = threads.filter((t) => t.root.resolved_at);
  const shown = tab === "open" ? open : resolvedThreads;

  // Opening a resolved thread from a link switches to its tab.
  useEffect(() => {
    if (!activeThread) return;
    const t = threads.find((x) => x.root.id === activeThread || x.root.anchor === activeThread);
    if (t) setTab(t.root.resolved_at ? "resolved" : "open");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeThread, comments.data]);

  async function startThread() {
    const body = draft.trim();
    if (!body) return;
    try {
      const created = await create.mutateAsync({
        body,
        mentions: mentionedIds(body, people),
        ...(pending ? { anchor: pending.threadId, quote: pending.quote } : {}),
      });
      setDraft("");
      onPendingDone();
      setTab("open");
      onActiveThread(created.id);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't post the comment.");
    }
  }

  function cancelPending() {
    if (pending && editor) removeCommentMark(editor, pending.threadId);
    setDraft("");
    onPendingDone();
  }

  function deleteComment(c: PageComment) {
    remove.mutate(c.id, {
      onSuccess: () => {
        if (!c.parent_id && c.anchor && editor) removeCommentMark(editor, c.anchor);
        toast.success(c.parent_id ? "Reply deleted" : "Thread deleted");
      },
      onError: (error) => toast.error(error.message),
    });
  }

  return (
    <aside
      aria-label="Comments"
      className="no-print bg-background fixed top-[5.75rem] right-0 bottom-0 z-20 flex w-full flex-col border-t border-l shadow-xl sm:w-[22rem]"
    >
      <div className="flex h-11 items-center gap-2 border-b px-3">
        <MessageSquare className="size-4" />
        <span className="text-sm font-medium">Comments</span>
        <div className="bg-muted ml-auto flex rounded-md p-0.5 text-xs">
          {(["open", "resolved"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={cn("rounded px-2 py-0.5 capitalize", tab === t ? "bg-background shadow-xs" : "text-muted-foreground")}
            >
              {t} {t === "open" ? open.length : resolvedThreads.length}
            </button>
          ))}
        </div>
        <Button variant="ghost" size="icon-sm" aria-label="Close comments" onClick={onClose}>
          <X className="size-4" />
        </Button>
      </div>

      <div className="border-b p-3">
        {pending && (
          <blockquote className="text-muted-foreground mb-2 line-clamp-2 border-l-2 border-amber-400 pl-2 text-xs italic">{pending.quote}</blockquote>
        )}
        <MentionTextarea
          value={draft}
          onChange={setDraft}
          onSubmit={() => void startThread()}
          people={people}
          autoFocus={Boolean(pending)}
          disabled={create.isPending}
          placeholder={pending ? "Comment on the selected text… (@ to mention)" : "Comment on this page… (@ to mention)"}
        />
        <div className="mt-2 flex items-center justify-between gap-2">
          <span className="text-muted-foreground text-[11px]">
            {canAnchor ? "Tip: select text in the page to comment on it." : "Enter to send · Shift+Enter for a new line"}
          </span>
          <div className="flex gap-1.5">
            {pending && (
              <Button size="sm" variant="ghost" className="h-7" onClick={cancelPending}>
                Cancel
              </Button>
            )}
            <Button size="sm" className="h-7" disabled={!draft.trim() || create.isPending} onClick={() => void startThread()}>
              Comment
            </Button>
          </div>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {comments.isPending ? (
          <div className="grid gap-3">
            {[0, 1].map((i) => (
              <Skeleton key={i} className="h-24 w-full" />
            ))}
          </div>
        ) : shown.length === 0 ? (
          <div className="text-muted-foreground grid place-items-center gap-2 py-12 text-center text-sm">
            <MessageSquare className="size-6 opacity-50" />
            {tab === "open" ? "No open comments." : "No resolved comments."}
          </div>
        ) : (
          <div className="grid gap-3">
            {shown.map((t) => (
              <ThreadCard
                key={t.root.id}
                thread={t}
                active={activeThread === t.root.id || (!!t.root.anchor && activeThread === t.root.anchor)}
                anchored={!!t.root.anchor && anchored.has(t.root.anchor)}
                people={people}
                userId={userId}
                isAdmin={isAdmin}
                onSelect={() => {
                  onActiveThread(t.root.id);
                  if (t.root.anchor) scrollToThread(t.root.anchor);
                }}
                onReply={(body) =>
                  create.mutateAsync({ body, parent_id: t.root.id, mentions: mentionedIds(body, people) }).catch((error: Error) => {
                    toast.error(error.message);
                    throw error;
                  })
                }
                onEdit={(id, body) =>
                  update.mutateAsync({ id, body, mentions: mentionedIds(body, people) }).catch((error: Error) => toast.error(error.message))
                }
                onDelete={deleteComment}
                onResolve={(resolved) =>
                  resolve.mutate(
                    { id: t.root.id, resolved },
                    { onSuccess: () => toast.success(resolved ? "Resolved" : "Reopened"), onError: (e) => toast.error(e.message) },
                  )
                }
              />
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}

/** Start a comment on the editor's selection: highlights it and returns the pending thread. */
export function beginThread(editor: Editor, threadId: string): PendingThread | null {
  const { from, to } = editor.state.selection;
  const quote = editor.state.doc.textBetween(from, to, " ").trim().slice(0, 500);
  if (!quote || !addCommentMark(editor, threadId)) return null;
  return { threadId, quote };
}
