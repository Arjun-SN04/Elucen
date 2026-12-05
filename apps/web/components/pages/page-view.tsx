"use client";

import type { Editor } from "@tiptap/react";
import {
  ChevronRight,
  Clock,
  Download,
  FileText,
  ImagePlus,
  Link2,
  MessageSquare,
  MoreHorizontal,
  Printer,
  Shapes,
  Star,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { beginThread, CommentsPanel, type PendingThread } from "@/components/comments/comments-panel";
import { DatabaseView } from "@/components/database/database-view";
import { RowProperties } from "@/components/database/row-properties";
import { PageEditor, type SaveState } from "@/components/editor/page-editor";
import { IconPicker } from "@/components/pages/icon-picker";
import { COVER_GRADIENTS, PageCover } from "@/components/pages/page-cover";
import { PageIcon } from "@/components/pages/page-icon";
import { Presence } from "@/components/pages/presence";
import { ShareMenu } from "@/components/pages/share-menu";
import { VersionHistory } from "@/components/pages/version-history";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { useCurrentWorkspace } from "@/components/workspace/workspace-context";
import { useCollab, type CollabStatus } from "@/hooks/use-collab";
import { toThreads, useComments } from "@/hooks/use-comments";
import {
  uploadPageAsset,
  useFavorites,
  usePage,
  usePages,
  useToggleFavorite,
  useTrashPage,
  useUpdatePage,
  type PageDoc,
} from "@/hooks/use-pages";
import { ApiError } from "@/lib/api";
import { useSession } from "@/lib/auth-client";
import { COLLAB_URL, colorFor } from "@/lib/collab";
import { newThreadId, removeCommentMark } from "@/lib/comment-marks";
import { downloadText, safeFilename } from "@/lib/export-conversation";
import { pageToMarkdown } from "@/lib/page-markdown";
import { atLeast } from "@/lib/roles";
import { cn } from "@/lib/utils";
import { useRecentsStore } from "@/stores/recents-store";

/** The large page icon above the title: a quiet bordered tile with a line icon. */
const ICON_TILE = "bg-card relative grid size-16 place-items-center rounded-2xl border shadow-xs";

const LIVE_LABEL: Record<CollabStatus, string> = {
  connecting: "Connecting…",
  synced: "Saved",
  saving: "Saving…",
  offline: "Offline · changes will sync when you reconnect",
  denied: "Read-only",
};

/** How long to wait for the live document before showing the saved copy read-only. */
const LIVE_TIMEOUT_MS = 6000;

const SAVE_LABEL: Record<SaveState, string> = {
  saved: "Saved",
  saving: "Saving…",
  unsaved: "Editing…",
  error: "Couldn't save. Retrying when you type",
};

/** Hooks AI features into the editor; set by the AI commands module. */
export type EditorAddons = {
  slash?: React.ComponentProps<typeof PageEditor>["slash"];
  panel?: (editor: Editor, extras?: { onComment?: () => void }) => React.ReactNode;
};

export function PageView({ pageId, addons }: { pageId: string; addons?: EditorAddons }) {
  const workspace = useCurrentWorkspace();
  const router = useRouter();
  const canEdit = atLeast(workspace.role, "editor");
  const page = usePage(workspace.id, pageId);
  const pages = usePages(workspace.id);
  const update = useUpdatePage(workspace.id, pageId);
  const trash = useTrashPage(workspace.id);
  const favorites = useFavorites(workspace.id);
  const toggleFavorite = useToggleFavorite(workspace.id);
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [title, setTitle] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [editorKey, setEditorKey] = useState(0);
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const coverInput = useRef<HTMLInputElement>(null);
  const titleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const session = useSession();
  const me = session.data?.user;
  const isDatabase = page.data?.kind === "database";
  // A database page has no body to co-edit: its rows are edited through the API.
  const live = useCollab(pageId, Boolean(COLLAB_URL) && Boolean(page.data) && !isDatabase);
  const [liveTimedOut, setLiveTimedOut] = useState(false);
  const comments = useComments(workspace.id, pageId);
  const searchParams = useSearchParams();
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [activeThread, setActiveThread] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingThread | null>(null);

  // A notification or email link (?comment=<thread>) opens that thread.
  const linkedThread = searchParams.get("comment");
  useEffect(() => {
    if (!linkedThread) return;
    setCommentsOpen(true);
    setActiveThread(linkedThread);
  }, [linkedThread]);

  useEffect(() => {
    setLiveTimedOut(false);
    if (!live || live.ready) return;
    const t = setTimeout(() => setLiveTimedOut(true), LIVE_TIMEOUT_MS);
    return () => clearTimeout(t);
  }, [live, live?.ready]);

  const data = page.data;
  const visit = useRecentsStore((s) => s.visit);
  useEffect(() => {
    if (data && !data.archived_at) visit(workspace.id, { type: "page", id: data.id, title: data.title, icon: data.icon });
  }, [data, visit, workspace.id]);
  useEffect(() => {
    if (data) setTitle(data.title);
    // Only when a different page loads (or a version restore reloads it).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.id, editorKey]);

  useEffect(() => {
    const el = titleRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [title]);

  if (page.isPending) {
    return (
      <div className="mx-auto w-full max-w-3xl px-6 pt-24">
        <Skeleton className="h-12 w-2/3" />
        <Skeleton className="mt-6 h-40 w-full" />
      </div>
    );
  }
  if (page.error || !data) {
    const notFound = page.error instanceof ApiError && page.error.status === 404;
    return (
      <div className="mx-auto grid max-w-md place-items-center gap-3 px-6 py-24 text-center">
        <FileText className="text-muted-foreground size-8" />
        <p className="font-medium">{notFound ? "Page not found" : "Couldn't load this page"}</p>
        <Button asChild variant="outline">
          <Link href={`/w/${workspace.id}`}>Back to workspace</Link>
        </Button>
      </div>
    );
  }

  const archived = data.archived_at !== null;
  const editable = canEdit && !archived;
  const isFavorite = (favorites.data ?? []).some((f) => f.target_type === "page" && f.target_id === pageId);

  function changeTitle(next: string) {
    setTitle(next);
    if (titleTimer.current) clearTimeout(titleTimer.current);
    titleTimer.current = setTimeout(() => update.mutate({ title: next }), 400);
  }

  async function uploadCover(file: File) {
    try {
      const key = await uploadPageAsset(workspace.id, file);
      update.mutate({ cover: `asset:${key}` });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The upload failed.");
    }
  }

  const doc = (editor?.getJSON() ?? data.doc) as PageDoc;

  // Live editing once the shared document has synced; until then (or if the collaboration server
  // can't be reached or refuses) the saved copy is shown read-only.
  const useLive = Boolean(live?.ready) && live?.status !== "denied";
  const waitingForLive = Boolean(live) && !useLive && !liveTimedOut && live?.status !== "denied";
  const collab =
    live && useLive
      ? { provider: live.provider, ydoc: live.ydoc, user: { name: me?.name || me?.email || "Someone", color: colorFor(me?.id ?? "") } }
      : null;
  const editorEditable = editable && (!live || useLive);

  const threads = toThreads(comments.data ?? []);
  const openThreads = threads.filter((t) => !t.root.resolved_at).length;
  const resolvedAnchors = threads.filter((t) => t.root.resolved_at && t.root.anchor).map((t) => t.root.anchor!);
  const activeAnchor = threads.find((t) => t.root.id === activeThread)?.root.anchor ?? activeThread;

  function startComment() {
    if (!editor) return;
    const thread = beginThread(editor, newThreadId());
    if (!thread) return;
    setPending(thread);
    setActiveThread(null);
    setCommentsOpen(true);
  }

  function openThreadByAnchor(anchor: string) {
    const thread = threads.find((t) => t.root.anchor === anchor);
    setActiveThread(thread?.root.id ?? anchor);
    setCommentsOpen(true);
  }

  return (
    <div className="flex min-h-full flex-col">
      {/* Top bar */}
      <div className="no-print bg-background/80 sticky top-12 z-[5] flex h-11 items-center gap-2 px-4 backdrop-blur">
        <nav aria-label="Page path" className="text-muted-foreground flex min-w-0 flex-1 items-center gap-1 text-sm">
          {data.ancestors.map((a) => (
            <span key={a.id} className="flex min-w-0 items-center gap-1">
              <Link href={`/w/${workspace.id}/pages/${a.id}`} className="hover:text-foreground flex min-w-0 items-center gap-1.5">
                <PageIcon icon={a.icon} className="size-3.5" />
                <span className="truncate">{a.title || "Untitled"}</span>
              </Link>
              <ChevronRight className="size-3.5 shrink-0" />
            </span>
          ))}
          <span className="text-foreground flex min-w-0 items-center gap-1.5">
            <PageIcon icon={data.icon} className="size-3.5" />
            <span className="truncate">{title || "Untitled"}</span>
          </span>
        </nav>
        {live && <Presence others={live.others} />}
        {editable && (
          <span className="text-muted-foreground hidden max-w-56 truncate text-xs sm:inline">
            {live ? (useLive ? LIVE_LABEL[live.status] : "Reconnecting…") : SAVE_LABEL[saveState]}
          </span>
        )}
        <Button
          variant="ghost"
          size="sm"
          className="h-8 gap-1.5"
          aria-label={`Comments${openThreads ? `, ${openThreads} open` : ""}`}
          aria-pressed={commentsOpen}
          onClick={() => setCommentsOpen((o) => !o)}
        >
          <MessageSquare className="size-4" />
          {openThreads > 0 && <span className="text-xs tabular-nums">{openThreads}</span>}
        </Button>
        <ShareMenu workspaceId={workspace.id} page={data} canEdit={editable} isCreator={me?.id === data.created_by} />
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={isFavorite ? "Remove from favourites" : "Add to favourites"}
          aria-pressed={isFavorite}
          onClick={() => toggleFavorite.mutate({ type: "page", id: pageId, on: !isFavorite })}
        >
          <Star className={cn("size-4", isFavorite && "fill-amber-400 text-amber-400")} />
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label="Version history" onClick={() => setHistoryOpen(true)}>
          <Clock className="size-4" />
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label="More page actions">
              <MoreHorizontal className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuItem
              onSelect={() => {
                void navigator.clipboard.writeText(window.location.href);
                toast.success("Link copied");
              }}
            >
              <Link2 className="size-4" /> Copy link
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => downloadText(safeFilename(title || "Untitled"), pageToMarkdown(title, doc))}
            >
              <Download className="size-4" /> Export as Markdown
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setTimeout(() => window.print(), 50)}>
              <Printer className="size-4" /> Export as PDF
            </DropdownMenuItem>
            {editable && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  variant="destructive"
                  onSelect={() =>
                    trash.mutate(pageId, {
                      onSuccess: () => {
                        toast.success("Moved to trash");
                        router.push(`/w/${workspace.id}`);
                      },
                      onError: (error) => toast.error(error.message),
                    })
                  }
                >
                  <Trash2 className="size-4" /> Move to trash
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {archived && (
        <div className="bg-destructive/10 text-destructive no-print px-6 py-2 text-center text-sm">
          This page is in the trash. Restore it from the sidebar&apos;s Trash to edit it.
        </div>
      )}

      {data.cover && (
        <div className="group/cover relative">
          <PageCover workspaceId={workspace.id} cover={data.cover} />
          {editable && (
            <div className="no-print absolute right-4 bottom-3 flex gap-1.5 opacity-0 transition-opacity group-hover/cover:opacity-100">
              <CoverPicker
                onPick={(cover) => update.mutate({ cover })}
                onUpload={() => coverInput.current?.click()}
                label="Change cover"
              />
              <Button size="sm" variant="secondary" className="h-7 text-xs" onClick={() => update.mutate({ cover: null })}>
                Remove
              </Button>
            </div>
          )}
        </div>
      )}

      <article className={cn("mx-auto w-full px-6 pb-10 md:px-12", isDatabase ? "max-w-6xl" : "max-w-3xl")}>
        <div className={cn("group/head", data.cover ? "-mt-8" : "pt-16")}>
          {data.icon &&
            (editable ? (
              <Popover>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    className={cn(ICON_TILE, "hover:bg-muted focus-visible:ring-ring/50 transition-colors outline-none focus-visible:ring-2")}
                    aria-label="Change icon"
                  >
                    <PageIcon icon={data.icon} className="size-7" />
                  </button>
                </PopoverTrigger>
                <PopoverContent align="start" className="w-auto">
                  <IconPicker
                    value={data.icon}
                    onPick={(icon) => update.mutate({ icon })}
                    onRemove={() => update.mutate({ icon: null })}
                  />
                </PopoverContent>
              </Popover>
            ) : (
              <span className={ICON_TILE}>
                <PageIcon icon={data.icon} className="size-7" />
              </span>
            ))}
          {editable && (
            <div className="no-print text-muted-foreground mt-2 flex h-7 gap-1 opacity-0 transition-opacity group-hover/head:opacity-100 focus-within:opacity-100">
              {!data.icon && (
                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="ghost" size="sm" className="h-7 text-xs">
                      <Shapes className="size-3.5" /> Add icon
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent align="start" className="w-auto">
                    <IconPicker onPick={(icon) => update.mutate({ icon })} />
                  </PopoverContent>
                </Popover>
              )}
              {!data.cover && (
                <CoverPicker
                  onPick={(cover) => update.mutate({ cover })}
                  onUpload={() => coverInput.current?.click()}
                  label="Add cover"
                  ghost
                />
              )}
            </div>
          )}
          <textarea
            ref={titleRef}
            value={title}
            rows={1}
            readOnly={!editable}
            // A brand-new page starts with the cursor in its title.
            autoFocus={editable && !data.title}
            maxLength={500}
            placeholder="Untitled"
            aria-label="Page title"
            onChange={(e) => changeTitle(e.target.value.replace(/\n/g, ""))}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                // Move focus now, not on the next frame, so the next keystroke lands in the body.
                editor?.view.focus();
                editor?.commands.focus("start");
              }
            }}
            className="placeholder:text-muted-foreground/50 mt-2 block w-full resize-none overflow-hidden bg-transparent text-4xl leading-tight font-bold tracking-[-0.025em] outline-none"
          />
        </div>

        {/* Resolved threads lose their highlight; the open thread stands out. */}
        <style>{[
          ...resolvedAnchors.map((a) => `.comment-mark[data-thread-id="${CSS.escape(a)}"]{background:none;border-bottom:none}`),
          activeAnchor ? `.comment-mark[data-thread-id="${CSS.escape(activeAnchor)}"]{background:color-mix(in oklab,#f59e0b 40%,transparent)}` : "",
        ].join("")}</style>

        {live && !useLive && !waitingForLive && (
          <div className="no-print text-muted-foreground mt-6 rounded-md border border-dashed px-3 py-2 text-xs">
            {live.status === "denied"
              ? "Live editing isn't available for this page, so it's shown read-only."
              : "Can't reach the live editing server. Showing the last saved copy, read-only, while reconnecting…"}
          </div>
        )}

        {data.kind === "database_row" && data.parent_id && (
          <RowProperties workspaceId={workspace.id} databaseId={data.parent_id} rowId={pageId} editable={editable} />
        )}

        <div className="mt-6">
          {isDatabase ? (
            <DatabaseView workspaceId={workspace.id} databaseId={pageId} editable={editable} />
          ) : waitingForLive ? (
            <div className="bg-muted/40 h-40 animate-pulse rounded-lg" aria-label="Loading the page" />
          ) : (
            <PageEditor
              key={`${pageId}-${editorKey}-${collab ? "live" : "saved"}`}
              workspaceId={workspace.id}
              pageId={pageId}
              initialDoc={data.doc as PageDoc}
              pages={pages.data ?? []}
              editable={editorEditable}
              onSaveState={setSaveState}
              onReady={setEditor}
              slash={addons?.slash}
              collab={collab}
              onCommentClick={openThreadByAnchor}
            />
          )}
        </div>

        {data.backlinks.length > 0 && (
          <section className="no-print mt-4 border-t pt-4" aria-labelledby="backlinks-heading">
            <h2 id="backlinks-heading" className="text-muted-foreground mb-2 text-xs font-medium">
              Linked from {data.backlinks.length} page{data.backlinks.length === 1 ? "" : "s"}
            </h2>
            <div className="flex flex-wrap gap-1.5">
              {data.backlinks.map((b) => (
                <Link
                  key={b.id}
                  href={`/w/${workspace.id}/pages/${b.id}`}
                  className="hover:bg-muted inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-sm"
                >
                  <PageIcon icon={b.icon} />
                  {b.title || "Untitled"}
                </Link>
              ))}
            </div>
          </section>
        )}
      </article>

      {editor && addons?.panel?.(editor, { onComment: editorEditable ? startComment : undefined })}

      {commentsOpen && (
        <CommentsPanel
          workspaceId={workspace.id}
          pageId={pageId}
          userId={me?.id ?? ""}
          isAdmin={atLeast(workspace.role, "admin")}
          editor={editor}
          canAnchor={editorEditable}
          activeThread={activeThread}
          onActiveThread={setActiveThread}
          pending={pending}
          onPendingDone={() => setPending(null)}
          onClose={() => {
            // An unposted comment leaves no highlight behind.
            if (pending && editor) removeCommentMark(editor, pending.threadId);
            setPending(null);
            setCommentsOpen(false);
            setActiveThread(null);
            if (linkedThread) router.replace(`/w/${workspace.id}/pages/${pageId}`);
          }}
        />
      )}

      <VersionHistory
        workspaceId={workspace.id}
        pageId={pageId}
        open={historyOpen}
        onOpenChange={setHistoryOpen}
        canRestore={editable}
        current={() => ({ title, doc: (editor?.getJSON() ?? data.doc) as PageDoc })}
        onRestored={(restored, restoredTitle) => {
          setTitle(restoredTitle);
          if (collab && editor) {
            // Everyone editing sees the restored version; the collaboration server saves it.
            editor.commands.setContent(restored);
          } else {
            setEditorKey((k) => k + 1);
          }
          toast.success("Version restored");
        }}
      />
      <input
        ref={coverInput}
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void uploadCover(file);
          e.target.value = "";
        }}
      />
    </div>
  );
}

function CoverPicker({
  onPick,
  onUpload,
  label,
  ghost,
}: {
  onPick: (cover: string) => void;
  onUpload: () => void;
  label: string;
  ghost?: boolean;
}) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant={ghost ? "ghost" : "secondary"} size="sm" className="h-7 text-xs">
          <ImagePlus className="size-3.5" /> {label}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72">
        <p className="text-muted-foreground mb-2 text-xs font-medium">Gradients</p>
        <div className="grid grid-cols-4 gap-1.5">
          {Object.entries(COVER_GRADIENTS).map(([name, css]) => (
            <button
              key={name}
              type="button"
              onClick={() => onPick(`gradient:${name}`)}
              className="h-10 rounded-md border"
              style={{ background: css }}
              aria-label={`${name} cover`}
            />
          ))}
        </div>
        <Button variant="outline" size="sm" className="mt-3 w-full" onClick={onUpload}>
          Upload an image
        </Button>
      </PopoverContent>
    </Popover>
  );
}
