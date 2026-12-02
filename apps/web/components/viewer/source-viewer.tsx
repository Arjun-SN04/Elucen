"use client";

import { ExternalLink, Loader2 } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";

import { SourceIcon } from "@/components/sources/source-icon";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { TextViewer } from "@/components/viewer/text-viewer";
import { MediaPlayer } from "@/components/viewer/media-player";
import { YouTubePlayer } from "@/components/viewer/youtube-player";
import { useCurrentWorkspace } from "@/components/workspace/workspace-context";
import { useSource, useSourceFileUrl, useSourceText } from "@/hooks/use-sources";
import { findQuote } from "@/lib/highlight";
import { locationLabel } from "@/lib/locator";
import { useViewerStore } from "@/stores/viewer-store";

// pdf.js only runs in the browser.
const PdfViewer = dynamic(() => import("@/components/viewer/pdf-viewer"), {
  ssr: false,
  loading: () => (
    <div className="text-muted-foreground flex items-center gap-2 p-6 text-sm">
      <Loader2 className="size-4 animate-spin" aria-hidden /> Loading viewer…
    </div>
  ),
});

function Loading() {
  return (
    <div className="text-muted-foreground flex items-center gap-2 p-6 text-sm">
      <Loader2 className="size-4 animate-spin" aria-hidden /> Loading…
    </div>
  );
}

/** Side panel showing a cited source at the exact location (opened from citation pills). */
export function SourceViewer() {
  const workspace = useCurrentWorkspace();
  const { target, nonce, close } = useViewerStore();
  const sourceId = target?.sourceId ?? null;
  const isPdf = target?.type === "pdf";
  const source = useSource(workspace.id, sourceId);
  const text = useSourceText(workspace.id, sourceId);
  const isMedia = target?.type === "audio" || target?.type === "video";
  const fileUrl = useSourceFileUrl(workspace.id, sourceId, isPdf || isMedia);
  const locator = target?.locator ?? {};
  const focus = findQuote(text.data, locator, target?.quote);
  const passage =
    focus && text.data
      ? text.data.slice(focus.start, focus.end)
      : text.data && locator.char_start !== undefined && locator.char_end !== undefined
        ? text.data.slice(locator.char_start, locator.char_end)
        : (target?.quote ?? "");
  const videoId = typeof source.data?.metadata.video_id === "string" ? source.data.metadata.video_id : null;
  const deleted = source.error !== null && source.error !== undefined;

  let body: React.ReactNode;
  if (!target) body = null;
  else if (deleted) {
    body = (
      <div className="grid gap-2 p-6 text-sm">
        <p className="font-medium">This source was deleted.</p>
        {target.quote && <blockquote className="text-muted-foreground border-l-2 pl-3">{target.quote}</blockquote>}
      </div>
    );
  } else if (isPdf) {
    body = fileUrl.data ? (
      <PdfViewer url={fileUrl.data} page={locator.page ?? 1} passage={passage} nonce={nonce} />
    ) : fileUrl.error ? (
      <p className="text-destructive p-6 text-sm">Couldn&apos;t open the file.</p>
    ) : (
      <Loading />
    );
  } else {
    body = (
      <>
        {target.type === "youtube" && videoId && (
          <YouTubePlayer videoId={videoId} startMs={locator.start_ms ?? 0} nonce={nonce} />
        )}
        {isMedia && fileUrl.data && (
          <MediaPlayer url={fileUrl.data} kind={target.type as "audio" | "video"} startMs={locator.start_ms ?? 0} nonce={nonce} />
        )}
        {text.data !== undefined ? (
          <TextViewer
            text={text.data}
            start={focus?.start ?? locator.char_start}
            end={focus?.end ?? locator.char_end}
            nonce={nonce}
          />
        ) : text.error ? (
          <p className="text-destructive p-6 text-sm">Couldn&apos;t load the text.</p>
        ) : (
          <Loading />
        )}
      </>
    );
  }

  return (
    <Sheet open={!!target} onOpenChange={(open) => !open && close()}>
      <SheetContent side="right" className="flex flex-col gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-2xl" data-testid="source-viewer">
        <SheetHeader className="border-b pr-12">
          <SheetTitle className="flex min-w-0 items-center gap-2">
            {target && <SourceIcon type={target.type} />}
            <span className="truncate">{target?.title}</span>
          </SheetTitle>
          <SheetDescription className="flex items-center gap-3">
            <span>{locationLabel(locator) || "Cited passage"}</span>
            {target && !deleted && (
              <Button asChild variant="link" size="sm" className="h-auto p-0">
                <Link href={`/w/${workspace.id}/sources/${target.sourceId}`} onClick={close}>
                  Source details <ExternalLink className="size-3" aria-hidden />
                </Link>
              </Button>
            )}
          </SheetDescription>
        </SheetHeader>
        {body}
      </SheetContent>
    </Sheet>
  );
}
