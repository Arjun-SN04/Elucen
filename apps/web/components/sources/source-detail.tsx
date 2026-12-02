"use client";

import { ArrowLeft, ExternalLink, MessageSquare, Pencil, RefreshCw, RotateCw, Sparkles, Star, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { ConfirmDeleteSource } from "@/components/sources/confirm-delete-source";
import { EditSourceDialog, TagPill } from "@/components/sources/edit-source-dialog";
import { SourceIcon, SourceStatus, sourceTypeLabel } from "@/components/sources/source-icon";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useCurrentWorkspace } from "@/components/workspace/workspace-context";
import {
  canRefresh,
  isProcessing,
  useRefreshSource,
  useRetrySource,
  useSource,
  useSourceChunks,
  useSourceText,
  useSummarizeSource,
} from "@/hooks/use-sources";
import { asLocator, formatBytes, formatTimestamp, locationLabel } from "@/lib/locator";
import { atLeast } from "@/lib/roles";
import { cn } from "@/lib/utils";
import { useRecentsStore } from "@/stores/recents-store";
import { useFavorites, useToggleFavorite } from "@/hooks/use-pages";

const PREVIEW_CHARS = 4000;
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

function Meta({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="text-sm">{value}</dd>
    </div>
  );
}

export function SourceDetail({ sourceId }: { sourceId: string }) {
  const workspace = useCurrentWorkspace();
  const router = useRouter();
  const canEdit = atLeast(workspace.role, "editor");
  const source = useSource(workspace.id, sourceId);
  const ready = source.data?.status === "ready";
  const text = useSourceText(workspace.id, sourceId, ready);
  const chunks = useSourceChunks(workspace.id, sourceId);
  const retry = useRetrySource(workspace.id);
  const [showAll, setShowAll] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editing, setEditing] = useState(false);
  const refresh = useRefreshSource(workspace.id);
  const summarize = useSummarizeSource(workspace.id);
  const back = `/w/${workspace.id}/sources`;
  const visit = useRecentsStore((st) => st.visit);
  const favorites = useFavorites(workspace.id);
  const toggleFavorite = useToggleFavorite(workspace.id);
  const isFavorite = (favorites.data ?? []).some((f) => f.target_type === "source" && f.target_id === sourceId);
  useEffect(() => {
    if (source.data) visit(workspace.id, { type: "source", id: source.data.id, title: source.data.title, icon: source.data.type });
  }, [source.data, visit, workspace.id]);

  if (source.isPending) {
    return (
      <div className="mx-auto grid max-w-4xl gap-4 p-6 md:p-10">
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="h-32 w-full" />
      </div>
    );
  }
  if (source.error || !source.data) {
    return (
      <div className="mx-auto grid max-w-4xl gap-4 p-6 md:p-10">
        <p className="font-medium">Source not found</p>
        <p className="text-muted-foreground text-sm">It may have been deleted.</p>
        <Button asChild variant="outline" className="w-fit">
          <Link href={back}>Back to sources</Link>
        </Button>
      </div>
    );
  }

  const s = source.data;
  const questions = Array.isArray(s.metadata.suggested_questions)
    ? (s.metadata.suggested_questions as unknown[]).filter((q): q is string => typeof q === "string")
    : [];
  const fullText = text.data ?? "";
  const preview = showAll ? fullText : fullText.slice(0, PREVIEW_CHARS);
  const chunkItems = chunks.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <div className="mx-auto grid max-w-4xl gap-6 p-6 md:p-10">
      <Link href={back} className="text-muted-foreground hover:text-foreground flex w-fit items-center gap-1 text-sm">
        <ArrowLeft className="size-4" aria-hidden /> Sources
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-3">
          <SourceIcon type={s.type} className="mt-1.5 size-5" />
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight break-words">{s.title}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <SourceStatus source={s} />
              {(s.tags ?? []).map((t) => (
                <TagPill key={t} tag={t} />
              ))}
            </div>
          </div>
        </div>
        <div className="flex gap-2">
          {ready && (
            <Button asChild>
              <Link href={`/w/${workspace.id}/chat?source=${s.id}`}>
                <MessageSquare className="size-4" aria-hidden /> Ask about this
              </Link>
            </Button>
          )}
          {canEdit && s.status === "failed" && (
            <Button
              variant="outline"
              onClick={() => retry.mutate(s.id, { onError: (error) => toast.error(error.message) })}
            >
              <RotateCw className="size-4" aria-hidden /> Retry
            </Button>
          )}
          <Button
            variant="outline"
            size="icon"
            aria-label={isFavorite ? "Remove from favourites" : "Add to favourites"}
            aria-pressed={isFavorite}
            onClick={() => toggleFavorite.mutate({ type: "source", id: s.id, on: !isFavorite })}
          >
            <Star className={cn("size-4", isFavorite && "fill-amber-400 text-amber-400")} />
          </Button>
          {canEdit && canRefresh(s) && (
            <Button
              variant="outline"
              disabled={refresh.isPending}
              onClick={() =>
                refresh.mutate(s.id, {
                  onSuccess: () => toast.success("Fetching it again…"),
                  onError: (error) => toast.error(error.message),
                })
              }
            >
              <RefreshCw className="size-4" aria-hidden /> Re-fetch
            </Button>
          )}
          {canEdit && (
            <Button variant="outline" size="icon" aria-label="Edit name and tags" onClick={() => setEditing(true)}>
              <Pencil className="size-4" />
            </Button>
          )}
          {canEdit && (
            <Button variant="outline" size="icon" aria-label="Delete source" onClick={() => setConfirmDelete(true)}>
              <Trash2 className="size-4" />
            </Button>
          )}
        </div>
      </div>

      {s.status === "failed" && s.error && (
        <p className="border-destructive/40 bg-destructive/5 text-destructive rounded-md border p-3 text-sm">{s.error}</p>
      )}

      {ready && (s.summary || canEdit) && (
        <Card className="bg-muted/30">
          <CardContent className="flex gap-3 pt-6">
            <Sparkles className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden />
            <div className="grid min-w-0 flex-1 gap-2">
              {s.summary ? (
                <p className="text-[15px] leading-relaxed">{s.summary}</p>
              ) : (
                <p className="text-muted-foreground text-sm">No summary yet.</p>
              )}
              {canEdit && (
                <Button
                  variant="link"
                  size="sm"
                  className="text-muted-foreground h-auto w-fit p-0 text-xs"
                  disabled={summarize.isPending}
                  onClick={() => summarize.mutate(s.id, { onError: (error) => toast.error(error.message) })}
                >
                  {summarize.isPending ? "Writing…" : s.summary ? "Rewrite summary" : "Write a summary"}
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="pt-6">
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Meta label="Type" value={sourceTypeLabel(s.type)} />
            {s.page_count ? <Meta label="Pages" value={s.page_count} /> : null}
            {s.duration_ms ? <Meta label="Length" value={formatTimestamp(s.duration_ms)} /> : null}
            {s.size_bytes ? <Meta label="Size" value={formatBytes(s.size_bytes)} /> : null}
            <Meta label="Passages" value={ready ? s.chunk_count : "Not yet"} />
            <Meta label="Added" value={dateFormat.format(new Date(s.created_at))} />
            {typeof s.metadata.fetched_at === "string" && (
              <Meta label="Last fetched" value={dateFormat.format(new Date(s.metadata.fetched_at))} />
            )}
            {s.uri && (
              <div className="col-span-2 grid gap-0.5">
                <dt className="text-muted-foreground text-xs">Link</dt>
                <dd className="min-w-0 text-sm">
                  <a
                    href={s.uri}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="flex items-center gap-1 truncate underline-offset-4 hover:underline"
                  >
                    <span className="truncate">{s.uri}</span> <ExternalLink className="size-3 shrink-0" aria-hidden />
                  </a>
                </dd>
              </div>
            )}
          </dl>
        </CardContent>
      </Card>

      {questions.length > 0 && (
        <section aria-labelledby="questions-heading" className="grid gap-2">
          <h2 id="questions-heading" className="text-sm font-medium">
            Questions to ask
          </h2>
          <div className="flex flex-wrap gap-2">
            {questions.map((q) => (
              <Button key={q} variant="outline" size="sm" className="h-auto py-1.5 text-left whitespace-normal" asChild>
                <Link href={`/w/${workspace.id}/chat?source=${s.id}&q=${encodeURIComponent(q)}`}>{q}</Link>
              </Button>
            ))}
          </div>
        </section>
      )}

      {isProcessing(s) ? (
        <p className="text-muted-foreground text-sm">The text appears here once processing finishes.</p>
      ) : ready ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Extracted text</CardTitle>
          </CardHeader>
          <CardContent>
            {text.isPending ? (
              <Skeleton className="h-40 w-full" />
            ) : (
              <>
                <div className="text-muted-foreground max-h-[32rem] overflow-y-auto text-sm leading-relaxed whitespace-pre-wrap">
                  {preview}
                  {!showAll && fullText.length > PREVIEW_CHARS && "…"}
                </div>
                {fullText.length > PREVIEW_CHARS && (
                  <Button variant="link" className="mt-2 px-0" onClick={() => setShowAll((v) => !v)}>
                    {showAll ? "Show less" : `Show all (${Math.round(fullText.length / 1000)}k characters)`}
                  </Button>
                )}
              </>
            )}
          </CardContent>
        </Card>
      ) : null}

      {ready && chunkItems.length > 0 && (
        <details className="group rounded-lg border">
          <summary className="cursor-pointer px-4 py-3 text-sm font-medium">
            Passages used for search ({s.chunk_count})
          </summary>
          <ol className="grid gap-3 border-t p-4">
            {chunkItems.map((chunk) => (
              <li key={chunk.id} className="grid gap-1">
                <div className="text-muted-foreground flex gap-2 text-xs">
                  <span>#{chunk.ordinal + 1}</span>
                  <span>{locationLabel(asLocator(chunk.locator))}</span>
                  <span>{chunk.token_count} tokens</span>
                </div>
                <p className="line-clamp-4 text-sm">{chunk.content}</p>
              </li>
            ))}
          </ol>
          {chunks.hasNextPage && (
            <div className="border-t p-2 text-center">
              <Button variant="ghost" size="sm" onClick={() => void chunks.fetchNextPage()} disabled={chunks.isFetchingNextPage}>
                {chunks.isFetchingNextPage ? "Loading…" : "Load more passages"}
              </Button>
            </div>
          )}
        </details>
      )}

      <EditSourceDialog workspaceId={workspace.id} source={editing ? s : null} onOpenChange={setEditing} />
      <ConfirmDeleteSource
        workspaceId={workspace.id}
        source={confirmDelete ? s : null}
        onOpenChange={setConfirmDelete}
        onDeleted={() => router.push(back)}
      />
    </div>
  );
}
