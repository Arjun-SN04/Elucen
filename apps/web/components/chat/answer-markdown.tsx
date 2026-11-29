"use client";

import type { Citation } from "@elucen/api-client";
import { memo, useMemo } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import "katex/dist/katex.min.css";

import { CitationPill } from "@/components/chat/citation-pill";
import { citationNumber, linkCitations, normalizeMath } from "@/lib/citations";

/**
 * Renders an answer's Markdown with citation markers as pills. Raw HTML in the answer is not
 * rendered (react-markdown escapes it), and links open in a new tab without a referrer.
 */
export const AnswerMarkdown = memo(function AnswerMarkdown({
  text,
  citations,
}: {
  text: string;
  citations: Citation[];
}) {
  const byMarker = useMemo(() => new Map(citations.map((c) => [c.marker, c])), [citations]);
  const markdown = useMemo(() => linkCitations(normalizeMath(text), new Set(byMarker.keys())), [text, byMarker]);

  const components = useMemo<Components>(
    () => ({
      a({ href, children }) {
        const n = citationNumber(href);
        if (n !== null) {
          const citation = byMarker.get(n);
          return citation ? <CitationPill citation={citation} /> : <>{children}</>;
        }
        return (
          <a href={href} target="_blank" rel="noopener noreferrer nofollow" className="underline underline-offset-4">
            {children}
          </a>
        );
      },
      p: ({ children }) => <p className="my-2 leading-7 first:mt-0 last:mb-0">{children}</p>,
      ul: ({ children }) => <ul className="my-2 list-disc space-y-1 pl-5">{children}</ul>,
      ol: ({ children }) => <ol className="my-2 list-decimal space-y-1 pl-5">{children}</ol>,
      li: ({ children }) => <li className="leading-7">{children}</li>,
      h1: ({ children }) => <h3 className="mt-4 mb-2 font-semibold">{children}</h3>,
      h2: ({ children }) => <h3 className="mt-4 mb-2 font-semibold">{children}</h3>,
      h3: ({ children }) => <h4 className="mt-3 mb-1 font-semibold">{children}</h4>,
      blockquote: ({ children }) => <blockquote className="text-muted-foreground my-2 border-l-2 pl-3">{children}</blockquote>,
      code: ({ children, className }) =>
        className ? (
          <code className={className}>{children}</code>
        ) : (
          <code className="bg-muted rounded px-1 py-0.5 font-mono text-[0.85em]">{children}</code>
        ),
      pre: ({ children }) => <pre className="bg-muted my-2 overflow-x-auto rounded-md p-3 font-mono text-xs">{children}</pre>,
      table: ({ children }) => (
        <div className="my-2 overflow-x-auto">
          <table className="w-full border-collapse text-sm">{children}</table>
        </div>
      ),
      th: ({ children }) => <th className="border px-2 py-1 text-left font-medium">{children}</th>,
      td: ({ children }) => <td className="border px-2 py-1">{children}</td>,
    }),
    [byMarker],
  );

  return (
    <div className="text-sm break-words">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, [remarkMath, { singleDollarTextMath: false }]]}
        rehypePlugins={[[rehypeKatex, { throwOnError: false, strict: "ignore" }]]}
        components={components}
      >
        {markdown}
      </ReactMarkdown>
    </div>
  );
});
