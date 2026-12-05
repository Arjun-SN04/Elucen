"use client";

import type { Citation } from "@elucen/api-client";
import { useState } from "react";

import { SourceIcon } from "@/components/sources/source-icon";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { asLocator, locationLabel } from "@/lib/locator";
import { useViewerStore } from "@/stores/viewer-store";

/** "en.wikipedia.org" from a web citation's URL. */
export function citationDomain(citation: Citation): string {
  if (!citation.url) return "";
  try {
    return new URL(citation.url).hostname.replace(/^www\./, "");
  } catch {
    return citation.url;
  }
}

/** A citation's location: the page/time/heading in a source, or the website for web results. */
export function citationLocation(citation: Citation): string {
  return citation.url ? citationDomain(citation) : locationLabel(asLocator(citation.locator));
}

let navigate: ((href: string) => void) | null = null;

/** The workspace shell registers the router here so citations to pages can open them. */
export function setCitationNavigator(fn: ((href: string) => void) | null) {
  navigate = fn;
}

/** The page a citation points at, for citations of the workspace's own pages. */
export function citationPageId(citation: Citation): string | null {
  const id = (citation.locator as Record<string, unknown> | null)?.page_id;
  return citation.source_type === "page" && typeof id === "string" ? id : null;
}

export function openCitation(citation: Citation) {
  const pageId = citationPageId(citation);
  if (pageId) {
    const wid = window.location.pathname.match(/^\/w\/([^/]+)/)?.[1];
    const href = wid ? `/w/${wid}/pages/${pageId}` : null;
    if (href) (navigate ?? ((h: string) => window.location.assign(h)))(href);
    return;
  }
  if (citation.url) {
    // Only ever open http(s) pages from citations.
    if (/^https?:\/\//i.test(citation.url)) window.open(citation.url, "_blank", "noopener,noreferrer");
    return;
  }
  if (!citation.source_id) return;
  useViewerStore.getState().open({
    sourceId: citation.source_id,
    title: citation.source_title,
    type: citation.source_type,
    locator: asLocator(citation.locator),
    quote: citation.quote,
  });
}

/** A small numbered pill. Hover shows the source and snippet; click opens the source viewer. */
export function CitationPill({ citation }: { citation: Citation }) {
  const location = citationLocation(citation);
  // Controlled, so opening the source closes the preview (it would float over the viewer).
  const [open, setOpen] = useState(false);
  return (
    <HoverCard openDelay={150} closeDelay={80} open={open} onOpenChange={setOpen}>
      <HoverCardTrigger asChild>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            openCitation(citation);
          }}
          className="bg-primary/10 text-primary hover:bg-primary hover:text-primary-foreground focus-visible:ring-ring mx-0.5 inline-flex h-[1.15rem] min-w-[1.15rem] -translate-y-px items-center justify-center rounded-full px-1 align-middle text-[0.7rem] leading-none font-semibold tabular-nums transition-colors focus-visible:ring-2 focus-visible:outline-none"
          aria-label={`Source ${citation.marker}: ${citation.source_title}${location ? `, ${location}` : ""}`}
          data-testid="citation-pill"
        >
          {citation.marker}
        </button>
      </HoverCardTrigger>
      <HoverCardContent className="w-80" side="top">
        <div className="grid gap-2">
          <div className="flex min-w-0 items-center gap-2 text-sm font-medium">
            <SourceIcon type={citation.source_type} />
            <span className="truncate">{citation.source_title}</span>
          </div>
          {location && <p className="text-muted-foreground text-xs">{location}</p>}
          <p className="text-muted-foreground line-clamp-5 text-xs leading-relaxed">{citation.quote}</p>
          <p className="text-primary text-xs">
            {citation.url ? "Click to open the web page" : citationPageId(citation) ? "Click to open the page" : "Click to open the source"}
          </p>
        </div>
      </HoverCardContent>
    </HoverCard>
  );
}
