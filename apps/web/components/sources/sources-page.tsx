"use client";

import { FileUp, MoreHorizontal, Pencil, RefreshCw, RotateCw, Trash2, UploadCloud } from "lucide-react";
import Link from "next/link";
import { useMemo, useRef, useState, type DragEvent } from "react";
import { toast } from "sonner";

import { AddLinkDialog } from "@/components/sources/add-link-dialog";
import { GoogleDriveButton } from "@/components/sources/google-drive-button";
import { ConfirmDeleteSource } from "@/components/sources/confirm-delete-source";
import { EditSourceDialog, TagPill } from "@/components/sources/edit-source-dialog";
import { SourceIcon, SourceStatus, sourceTypeLabel } from "@/components/sources/source-icon";
import { UploadQueue, useUploadQueue } from "@/components/sources/upload-queue";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useCurrentWorkspace } from "@/components/workspace/workspace-context";
import { canRefresh, useRefreshSource, useRetrySource, useSources, type Source } from "@/hooks/use-sources";
import { formatBytes, formatTimestamp } from "@/lib/locator";
import { atLeast } from "@/lib/roles";
import { ACCEPTED_FILE_TYPES } from "@/lib/schemas";
import { cn } from "@/lib/utils";

function details(source: Source): string {
  const parts: string[] = [];
  if (source.page_count) parts.push(`${source.page_count} page${source.page_count === 1 ? "" : "s"}`);
  if (source.duration_ms) parts.push(formatTimestamp(source.duration_ms));
  if (source.size_bytes) parts.push(formatBytes(source.size_bytes));
  if (!parts.length && source.uri) parts.push(new URL(source.uri).hostname.replace(/^www\./, ""));
  return parts.join(" · ");
}

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

export function SourcesPage() {
  const workspace = useCurrentWorkspace();
  const canEdit = atLeast(workspace.role, "editor");
  const sources = useSources(workspace.id);
  const retry = useRetrySource(workspace.id);
  const { uploads, start, dismiss } = useUploadQueue(workspace.id);
  const [dragging, setDragging] = useState(false);
  const [toDelete, setToDelete] = useState<Source | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const refresh = useRefreshSource(workspace.id);
  const [toEdit, setToEdit] = useState<Source | null>(null);
  const [typeFilter, setTypeFilter] = useState<string | null>(null);
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const all = useMemo(() => sources.data?.pages.flatMap((p) => p.items) ?? [], [sources.data]);
  const types = useMemo(() => [...new Set(all.map((s) => s.type))], [all]);
  const tags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of all) for (const t of s.tags ?? []) counts.set(t, (counts.get(t) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([t]) => t);
  }, [all]);
  const items = all.filter(
    (s) => (!typeFilter || s.type === typeFilter) && (!tagFilter || (s.tags ?? []).includes(tagFilter)),
  );
  const filtering = typeFilter !== null || tagFilter !== null;

  function onDrop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    if (!canEdit) return;
    start(Array.from(event.dataTransfer.files));
  }

  return (
    <div
      className="relative mx-auto grid max-w-5xl gap-6 p-6 md:p-10"
      onDragOver={(e) => {
        if (!canEdit || !e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={onDrop}
    >
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Sources</h1>
          <p className="text-muted-foreground mt-1 text-sm">
            Documents, web pages and videos Elucen answers from.
          </p>
        </div>
        {canEdit && (
          <div className="flex gap-2">
            <AddLinkDialog workspaceId={workspace.id} />
            <GoogleDriveButton workspaceId={workspace.id} />
            <Button onClick={() => fileInput.current?.click()}>
              <FileUp className="size-4" aria-hidden /> Upload files
            </Button>
            <input
              ref={fileInput}
              type="file"
              multiple
              hidden
              accept={ACCEPTED_FILE_TYPES.join(",")}
              aria-label="Choose files to upload"
              data-testid="file-input"
              onChange={(e) => {
                start(Array.from(e.target.files ?? []));
                e.target.value = "";
              }}
            />
          </div>
        )}
      </div>

      <UploadQueue uploads={uploads} onDismiss={dismiss} />

      {all.length > 0 && (types.length > 1 || tags.length > 0) && (
        <div className="flex flex-wrap items-center gap-1.5" role="toolbar" aria-label="Filter sources">
          <FilterChip active={!filtering} onClick={() => (setTypeFilter(null), setTagFilter(null))}>
            All <span className="text-muted-foreground tabular-nums">{all.length}</span>
          </FilterChip>
          {types.length > 1 &&
            types.map((t) => (
              <FilterChip key={t} active={typeFilter === t} onClick={() => setTypeFilter(typeFilter === t ? null : t)}>
                <SourceIcon type={t} className="size-3.5" /> {sourceTypeLabel(t)}
              </FilterChip>
            ))}
          {tags.length > 0 && <span className="bg-border mx-1 h-4 w-px" aria-hidden />}
          {tags.map((t) => (
            <FilterChip key={t} active={tagFilter === t} onClick={() => setTagFilter(tagFilter === t ? null : t)}>
              #{t}
            </FilterChip>
          ))}
        </div>
      )}

      {sources.isPending ? (
        <div className="grid gap-2">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      ) : sources.error ? (
        <p className="text-destructive text-sm">Couldn&apos;t load sources. {sources.error.message}</p>
      ) : all.length > 0 && items.length === 0 ? (
        <p className="text-muted-foreground rounded-lg border border-dashed p-8 text-center text-sm">
          No sources match these filters.{" "}
          <button type="button" className="text-foreground underline underline-offset-4" onClick={() => (setTypeFilter(null), setTagFilter(null))}>
            Clear filters
          </button>
        </p>
      ) : items.length === 0 ? (
        <button
          type="button"
          disabled={!canEdit}
          onClick={() => fileInput.current?.click()}
          className="hover:bg-muted/40 focus-visible:ring-ring grid place-items-center gap-3 rounded-xl border-2 border-dashed px-6 py-16 text-center transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:cursor-default"
        >
          <UploadCloud className="text-muted-foreground size-10" aria-hidden />
          <div>
            <p className="font-medium">{canEdit ? "Add your first source" : "No sources yet"}</p>
            <p className="text-muted-foreground mt-1 max-w-sm text-sm">
              {canEdit
                ? `Drop documents (PDF, Word, PowerPoint, Excel, CSV, EPUB, text) or recordings (audio and video up to 25 MB) here, or add a web page or YouTube link.`
                : "Editors can add documents, web pages and videos. Once they do, you can ask questions about them."}
            </p>
          </div>
        </button>
      ) : (
        <div className="rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead className="hidden md:table-cell">Details</TableHead>
                <TableHead className="hidden sm:table-cell">Added</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="w-10">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((source) => (
                <TableRow key={source.id} data-testid="source-row">
                  <TableCell className="max-w-0 w-full">
                    <Link
                      href={`/w/${workspace.id}/sources/${source.id}`}
                      className="flex min-w-0 items-center gap-2.5 font-medium hover:underline"
                    >
                      <SourceIcon type={source.type} />
                      <span className="truncate">{source.title}</span>
                    </Link>
                    {(source.tags ?? []).length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1 pl-6.5">
                        {(source.tags ?? []).map((t) => (
                          <button key={t} type="button" onClick={() => setTagFilter(t)} aria-label={`Show sources tagged ${t}`}>
                            <TagPill tag={t} active={tagFilter === t} />
                          </button>
                        ))}
                      </div>
                    )}
                    {source.status === "failed" && source.error && (
                      <p className="text-destructive mt-1 truncate pl-6.5 text-xs" title={source.error}>
                        {source.error}
                      </p>
                    )}
                  </TableCell>
                  <TableCell className="text-muted-foreground hidden text-xs whitespace-nowrap md:table-cell">
                    <span className="sr-only">{sourceTypeLabel(source.type)}, </span>
                    {details(source)}
                  </TableCell>
                  <TableCell className="text-muted-foreground hidden text-xs whitespace-nowrap sm:table-cell">
                    {dateFormat.format(new Date(source.created_at))}
                  </TableCell>
                  <TableCell>
                    <SourceStatus source={source} />
                  </TableCell>
                  <TableCell>
                    {canEdit && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" className="size-8" aria-label={`Actions for ${source.title}`}>
                            <MoreHorizontal className="size-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          {source.status === "failed" && (
                            <>
                              <DropdownMenuItem
                                onSelect={() =>
                                  retry.mutate(source.id, { onError: (error) => toast.error(error.message) })
                                }
                              >
                                <RotateCw className="size-4" /> Retry
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                            </>
                          )}
                          <DropdownMenuItem onSelect={() => setToEdit(source)}>
                            <Pencil className="size-4" /> Edit name and tags
                          </DropdownMenuItem>
                          {canRefresh(source) && (
                            <DropdownMenuItem
                              onSelect={() =>
                                refresh.mutate(source.id, {
                                  onSuccess: () => toast.success("Fetching it again…"),
                                  onError: (error) => toast.error(error.message),
                                })
                              }
                            >
                              <RefreshCw className="size-4" /> Re-fetch
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuSeparator />
                          <DropdownMenuItem variant="destructive" onSelect={() => setToDelete(source)}>
                            <Trash2 className="size-4" /> Delete
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {sources.hasNextPage && (
            <div className="border-t p-2 text-center">
              <Button variant="ghost" size="sm" disabled={sources.isFetchingNextPage} onClick={() => void sources.fetchNextPage()}>
                {sources.isFetchingNextPage ? "Loading…" : "Load more"}
              </Button>
            </div>
          )}
        </div>
      )}

      <div
        aria-hidden
        className={cn(
          "bg-primary/5 border-primary pointer-events-none absolute inset-2 grid place-items-center rounded-xl border-2 border-dashed transition-opacity",
          dragging ? "opacity-100" : "opacity-0",
        )}
      >
        <p className="bg-background rounded-md px-3 py-1.5 text-sm font-medium shadow">Drop files to upload</p>
      </div>

      <EditSourceDialog
        workspaceId={workspace.id}
        source={toEdit}
        knownTags={tags}
        onOpenChange={(open) => !open && setToEdit(null)}
      />
      <ConfirmDeleteSource
        workspaceId={workspace.id}
        source={toDelete}
        onOpenChange={(open) => !open && setToDelete(null)}
      />
    </div>
  );
}

function FilterChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "focus-visible:ring-ring inline-flex h-7 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none",
        active ? "bg-foreground text-background border-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}
