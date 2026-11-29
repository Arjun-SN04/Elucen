"use client";

import "react-pdf/dist/Page/AnnotationLayer.css";
import "react-pdf/dist/Page/TextLayer.css";

import { ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Document, Page, pdfjs } from "react-pdf";

import { Button } from "@/components/ui/button";
import { inPassage, normalizeText } from "@/lib/highlight";

// Must be set in the module that renders react-pdf components (see react-pdf's README).
pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/**
 * Renders one PDF page at a time, opened at `page`. Text-layer runs that belong to `passage`
 * are highlighted, and the first highlight is scrolled into view.
 */
export default function PdfViewer({
  url,
  page,
  passage,
  nonce,
}: {
  url: string;
  page: number;
  passage: string;
  nonce: number;
}) {
  const [numPages, setNumPages] = useState<number | null>(null);
  const [current, setCurrent] = useState(page);
  const [width, setWidth] = useState(560);
  const container = useRef<HTMLDivElement>(null);
  const normalized = useMemo(() => normalizeText(passage), [passage]);

  useEffect(() => setCurrent(page), [page, nonce]);

  useEffect(() => {
    const el = container.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(Math.max(280, Math.floor(entry.contentRect.width)));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // react-pdf inserts this HTML into the text layer; escape everything that comes from the PDF.
  const renderText = useCallback(
    ({ str }: { str: string }) =>
      normalized && inPassage(str, normalized) ? `<mark class="pdf-hit">${escapeHtml(str)}</mark>` : escapeHtml(str),
    [normalized],
  );

  const scrollToHit = useCallback(() => {
    requestAnimationFrame(() => {
      container.current?.querySelector("mark.pdf-hit")?.scrollIntoView({ block: "center", behavior: "smooth" });
    });
  }, []);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between gap-2 border-b px-4 py-2 text-sm">
        <Button
          variant="ghost"
          size="icon"
          className="size-8"
          aria-label="Previous page"
          disabled={current <= 1}
          onClick={() => setCurrent((p) => Math.max(1, p - 1))}
        >
          <ChevronLeft className="size-4" />
        </Button>
        <span className="tabular-nums" aria-live="polite" data-testid="pdf-page-indicator">
          Page {current}
          {numPages ? ` of ${numPages}` : ""}
        </span>
        <Button
          variant="ghost"
          size="icon"
          className="size-8"
          aria-label="Next page"
          disabled={numPages !== null && current >= numPages}
          onClick={() => setCurrent((p) => (numPages ? Math.min(numPages, p + 1) : p + 1))}
        >
          <ChevronRight className="size-4" />
        </Button>
      </div>
      <div ref={container} className="bg-muted/40 min-h-0 flex-1 overflow-auto p-4">
        <Document
          file={url}
          onLoadSuccess={(doc) => setNumPages(doc.numPages)}
          loading={
            <div className="text-muted-foreground flex items-center gap-2 p-6 text-sm">
              <Loader2 className="size-4 animate-spin" aria-hidden /> Loading PDF…
            </div>
          }
          error={<p className="text-destructive p-6 text-sm">Couldn&apos;t load this PDF.</p>}
        >
          <Page
            pageNumber={current}
            width={width - 32}
            customTextRenderer={renderText}
            onRenderTextLayerSuccess={current === page ? scrollToHit : undefined}
            className="mx-auto shadow-sm"
          />
        </Document>
      </div>
    </div>
  );
}
