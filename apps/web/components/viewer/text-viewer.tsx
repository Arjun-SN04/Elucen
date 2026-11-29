"use client";

import { useEffect, useRef } from "react";

import { splitAtRange } from "@/lib/highlight";

/** The source's extracted text with the cited passage highlighted and scrolled into view. */
export function TextViewer({
  text,
  start,
  end,
  nonce,
}: {
  text: string;
  start?: number;
  end?: number;
  nonce: number;
}) {
  const mark = useRef<HTMLElement>(null);
  const [before, passage, after] = splitAtRange(text, start, end);

  useEffect(() => {
    mark.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [nonce, start]);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
      <div className="text-muted-foreground text-sm leading-relaxed whitespace-pre-wrap">
        {before}
        {passage && (
          <mark ref={mark} className="text-foreground rounded-sm bg-amber-200/70 px-0.5 dark:bg-amber-400/30" data-testid="text-hit">
            {passage}
          </mark>
        )}
        {after}
      </div>
    </div>
  );
}
