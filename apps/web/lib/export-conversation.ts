import type { Citation } from "@elucen/api-client";

import { asLocator, locationLabel } from "@/lib/locator";

interface ExportMessage {
  role: string;
  content: string;
  citations: Citation[];
  created_at: string;
}

function sourceLine(c: Citation): string {
  const where = c.url ?? locationLabel(asLocator(c.locator));
  return `${c.marker}. ${c.source_title}${where ? ` (${where})` : ""}`;
}

/** A conversation as Markdown: each question, each answer with its numbered sources. */
export function conversationMarkdown(title: string, messages: ExportMessage[]): string {
  const lines = [`# ${title}`, "", `_Exported from Elucen on ${new Date().toLocaleString()}_`, ""];
  for (const m of messages) {
    if (m.role === "user") {
      lines.push(`## ${m.content.replace(/\n+/g, " ")}`, "");
    } else {
      lines.push(m.content.trim(), "");
      if (m.citations.length) {
        lines.push("**Sources**", "", ...m.citations.map(sourceLine), "");
      }
    }
  }
  return lines.join("\n");
}

export function downloadText(filename: string, text: string, type = "text/markdown") {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function safeFilename(title: string): string {
  return (title.replace(/[^\p{L}\p{N}\- ]+/gu, "").trim().replace(/\s+/g, "-").slice(0, 60) || "conversation") + ".md";
}
