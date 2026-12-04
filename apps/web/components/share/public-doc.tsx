import type { ReactNode } from "react";

import { CALLOUT_ICONS, calloutKey } from "@/lib/callout-icons";

/** A node of a page document (Tiptap JSON). */
export interface DocNode {
  type?: string;
  attrs?: Record<string, unknown>;
  content?: DocNode[];
  text?: string;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
}

function safeHref(href: unknown): string | null {
  if (typeof href !== "string") return null;
  try {
    const url = new URL(href);
    return ["http:", "https:", "mailto:"].includes(url.protocol) ? url.toString() : null;
  } catch {
    return null;
  }
}

function renderText(node: DocNode, key: number): ReactNode {
  let out: ReactNode = node.text ?? "";
  for (const mark of node.marks ?? []) {
    switch (mark.type) {
      case "bold":
        out = <strong>{out}</strong>;
        break;
      case "italic":
        out = <em>{out}</em>;
        break;
      case "strike":
        out = <s>{out}</s>;
        break;
      case "underline":
        out = <u>{out}</u>;
        break;
      case "code":
        out = <code>{out}</code>;
        break;
      case "link": {
        const href = safeHref(mark.attrs?.href);
        if (href) out = <a href={href} target="_blank" rel="noopener noreferrer nofollow ugc">{out}</a>;
        break;
      }
      // Comments and other marks don't show on public pages.
    }
  }
  return <span key={key}>{out}</span>;
}

function children(node: DocNode): ReactNode[] {
  return (node.content ?? []).map((child, i) => renderNode(child, i));
}

function cellProps(node: DocNode) {
  const colspan = Number(node.attrs?.colspan ?? 1);
  const rowspan = Number(node.attrs?.rowspan ?? 1);
  return { colSpan: colspan > 1 ? colspan : undefined, rowSpan: rowspan > 1 ? rowspan : undefined };
}

function renderNode(node: DocNode, key: number): ReactNode {
  const a = node.attrs ?? {};
  switch (node.type) {
    case "text":
      return renderText(node, key);
    case "paragraph":
      return <p key={key}>{children(node)}</p>;
    case "heading": {
      const level = Math.min(Math.max(Number(a.level) || 2, 1), 3);
      const Tag = (`h${level}` as "h1" | "h2" | "h3");
      return <Tag key={key}>{children(node)}</Tag>;
    }
    case "bulletList":
      return <ul key={key}>{children(node)}</ul>;
    case "orderedList":
      return <ol key={key} start={Number(a.start) || 1}>{children(node)}</ol>;
    case "listItem":
      return <li key={key}>{children(node)}</li>;
    case "taskList":
      return <ul key={key} data-type="taskList">{children(node)}</ul>;
    case "taskItem":
      return (
        <li key={key} data-checked={a.checked ? "true" : "false"}>
          <label>
            <input type="checkbox" checked={Boolean(a.checked)} disabled readOnly />
          </label>
          <div>{children(node)}</div>
        </li>
      );
    case "blockquote":
      return <blockquote key={key}>{children(node)}</blockquote>;
    case "horizontalRule":
      return <hr key={key} />;
    case "hardBreak":
      return <br key={key} />;
    case "codeBlock":
      return (
        <pre key={key}>
          <code>{(node.content ?? []).map((c) => c.text ?? "").join("")}</code>
        </pre>
      );
    case "callout": {
      const Icon = CALLOUT_ICONS[calloutKey(a.emoji)]!;
      return (
        <div key={key} className="callout bg-muted/40 my-2 flex gap-3 rounded-lg border px-4 py-3">
          <Icon className="text-muted-foreground mt-1 size-[18px] shrink-0" strokeWidth={1.75} aria-hidden />
          <div className="min-w-0 flex-1">{children(node)}</div>
        </div>
      );
    }
    case "image":
      return typeof a.src === "string" && safeHref(a.src) ? (
        // eslint-disable-next-line @next/next/no-img-element -- short-lived storage URL
        <img key={key} src={a.src} alt={typeof a.alt === "string" ? a.alt : ""} className="mx-auto my-3 max-h-[36rem] rounded-lg" />
      ) : null;
    case "mention":
      return (
        <span key={key} className="page-mention">
          @{typeof a.label === "string" ? a.label : "page"}
        </span>
      );
    case "table": {
      const firstRow = node.content?.[0]?.content ?? [];
      const widths = firstRow.flatMap((cell) => {
        const w = cell.attrs?.colwidth;
        const span = Number(cell.attrs?.colspan ?? 1);
        return Array.isArray(w) ? w : Array.from({ length: span }, () => null);
      });
      return (
        <div key={key} className="overflow-x-auto">
          <table>
            {widths.some(Boolean) && (
              <colgroup>
                {widths.map((w, i) => (
                  <col key={i} style={typeof w === "number" ? { width: w } : undefined} />
                ))}
              </colgroup>
            )}
            <tbody>{children(node)}</tbody>
          </table>
        </div>
      );
    }
    case "tableRow":
      return <tr key={key}>{children(node)}</tr>;
    case "tableHeader":
      return <th key={key} {...cellProps(node)}>{children(node)}</th>;
    case "tableCell":
      return <td key={key} {...cellProps(node)}>{children(node)}</td>;
    case "details":
      return (
        <details key={key} open className="my-2">
          {children(node)}
        </details>
      );
    case "detailsSummary":
      return <summary key={key} className="cursor-pointer font-medium">{children(node)}</summary>;
    case "detailsContent":
      return <div key={key} className="pl-5">{children(node)}</div>;
    default:
      // Unknown blocks: show their content rather than nothing.
      return node.content ? <div key={key}>{children(node)}</div> : null;
  }
}

/** A page document rendered as static HTML, for public (read-only) pages. */
export function PublicDoc({ doc }: { doc: DocNode }) {
  return <div className="page-editor">{children(doc)}</div>;
}
