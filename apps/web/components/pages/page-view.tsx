"use client";

import type { Editor } from "@tiptap/react";
import {
  ChevronRight,
  Clock,
  Download,
  FileText,
  ImagePlus,
  Link2,
  MoreHorizontal,
  Printer,
  SmilePlus,
  Star,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { PageEditor, type SaveState } from "@/components/editor/page-editor";
import { EmojiPicker } from "@/components/pages/emoji-picker";
import { COVER_GRADIENTS, PageCover } from "@/components/pages/page-cover";
import { PageIcon } from "@/components/pages/page-icon";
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
import { downloadText, safeFilename } from "@/lib/export-conversation";
import { pageToMarkdown } from "@/lib/page-markdown";
import { atLeast } from "@/lib/roles";
import { cn } from "@/lib/utils";
import { useRecentsStore } from "@/stores/recents-store";

const SAVE_LABEL: Record<SaveState, string> = {
  saved: "Saved",
  saving: "Saving…",
  unsaved: "Editing…",
  error: "Couldn't save. Retrying when you type",
};

/** Hooks AI features into the editor; set by the AI commands module. */
export type EditorAddons = {
  slash?: React.ComponentProps<typeof PageEditor>["slash"];
  panel?: (editor: Editor) => React.ReactNode;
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

  return (
    <div className="flex min-h-full flex-col">
      {/* Top bar */}
      <div className="no-print bg-background/80 sticky top-12 z-[5] flex h-11 items-center gap-2 px-4 backdrop-blur">
        <nav aria-label="Page path" className="text-muted-foreground flex min-w-0 flex-1 items-center gap-1 text-sm">
          {data.ancestors.map((a) => (
            <span key={a.id} className="flex min-w-0 items-center gap-1">
              <Link href={`/w/${workspace.id}/pages/${a.id}`} className="hover:text-foreground truncate">
                {a.icon ? `${a.icon} ` : ""}
                {a.title || "Untitled"}
              </Link>
              <ChevronRight className="size-3.5 shrink-0" />
            </span>
          ))}
          <span className="text-foreground truncate">{title || "Untitled"}</span>
        </nav>
        {editable && <span className="text-muted-foreground hidden text-xs sm:inline">{SAVE_LABEL[saveState]}</span>}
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

      <article className="mx-auto w-full max-w-3xl px-6 pb-10 md:px-12">
        <div className={cn("group/head", data.cover ? "-mt-10" : "pt-16")}>
          {data.icon &&
            (editable ? (
              <Popover>
                <PopoverTrigger asChild>
                  <button type="button" className="hover:bg-muted relative -ml-1 rounded-lg p-1 text-6xl leading-none" aria-label="Change icon">
                    {data.icon}
                  </button>
                </PopoverTrigger>
                <PopoverContent align="start" className="w-auto">
                  <EmojiPicker onPick={(icon) => update.mutate({ icon })} onRemove={() => update.mutate({ icon: null })} />
                </PopoverContent>
              </Popover>
            ) : (
              <span className="text-6xl leading-none">{data.icon}</span>
            ))}
          {editable && (
            <div className="no-print text-muted-foreground mt-2 flex h-7 gap-1 opacity-0 transition-opacity group-hover/head:opacity-100 focus-within:opacity-100">
              {!data.icon && (
                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="ghost" size="sm" className="h-7 text-xs">
                      <SmilePlus className="size-3.5" /> Add icon
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent align="start" className="w-auto">
                    <EmojiPicker onPick={(icon) => update.mutate({ icon })} />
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
            maxLength={500}
            placeholder="Untitled"
            aria-label="Page title"
            onChange={(e) => changeTitle(e.target.value.replace(/\n/g, ""))}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                editor?.commands.focus("start");
              }
            }}
            className="placeholder:text-muted-foreground/50 mt-2 block w-full resize-none overflow-hidden bg-transparent text-4xl leading-tight font-bold tracking-[-0.025em] outline-none"
          />
        </div>

        <div className="mt-6">
          <PageEditor
            key={`${pageId}-${editorKey}`}
            workspaceId={workspace.id}
            pageId={pageId}
            initialDoc={data.doc as PageDoc}
            pages={pages.data ?? []}
            editable={editable}
            onSaveState={setSaveState}
            onReady={setEditor}
            slash={addons?.slash}
          />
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

      {editor && addons?.panel?.(editor)}

      <VersionHistory
        workspaceId={workspace.id}
        pageId={pageId}
        open={historyOpen}
        onOpenChange={setHistoryOpen}
        canRestore={editable}
        onRestored={() => {
          setEditorKey((k) => k + 1);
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
