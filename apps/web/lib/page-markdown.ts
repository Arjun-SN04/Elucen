/** Convert an editor document (Tiptap JSON) to Markdown for export. */

type Mark = { type: string; attrs?: Record<string, unknown> };
type DocNode = { type: string; text?: string; attrs?: Record<string, unknown>; marks?: Mark[]; content?: DocNode[] };

function inline(nodes: DocNode[] = []): string {
  return nodes
    .map((n) => {
      if (n.type === "hardBreak") return "  \n";
      if (n.type === "mention") return `@${String(n.attrs?.label ?? "page")}`;
      if (n.type !== "text") return inline(n.content);
      let t = n.text ?? "";
      for (const mark of n.marks ?? []) {
        if (mark.type === "bold") t = `**${t}**`;
        else if (mark.type === "italic") t = `*${t}*`;
        else if (mark.type === "strike") t = `~~${t}~~`;
        else if (mark.type === "code") t = `\`${t}\``;
        else if (mark.type === "link") t = `[${t}](${String(mark.attrs?.href ?? "")})`;
      }
      return t;
    })
    .join("");
}

function indent(text: string, by: string): string {
  return text
    .split("\n")
    .map((line, i) => (i === 0 || !line ? line : by + line))
    .join("\n");
}

function block(node: DocNode, depth = 0): string {
  const children = node.content ?? [];
  switch (node.type) {
    case "doc":
      return children.map((c) => block(c, depth)).filter(Boolean).join("\n\n");
    case "paragraph":
      return inline(children);
    case "heading":
      return `${"#".repeat(Number(node.attrs?.level ?? 1))} ${inline(children)}`;
    case "blockquote":
      return children
        .map((c) => block(c, depth))
        .join("\n\n")
        .split("\n")
        .map((l) => `> ${l}`)
        .join("\n");
    case "callout":
      return `> ${String(node.attrs?.emoji ?? "💡")} ${children.map((c) => block(c, depth)).join("\n> ")}`;
    case "codeBlock":
      return `\`\`\`${String(node.attrs?.language ?? "")}\n${inline(children)}\n\`\`\``;
    case "horizontalRule":
      return "---";
    case "bulletList":
    case "orderedList":
    case "taskList":
      return children
        .map((item, i) => {
          const marker =
            node.type === "orderedList" ? `${i + 1}.` : node.type === "taskList" ? (item.attrs?.checked ? "- [x]" : "- [ ]") : "-";
          const body = (item.content ?? []).map((c) => block(c, depth + 1)).join("\n");
          return `${marker} ${indent(body, "   ")}`;
        })
        .join("\n");
    case "details": {
      const summary = children.find((c) => c.type === "detailsSummary");
      const content = children.find((c) => c.type === "detailsContent");
      return `**${inline(summary?.content)}**\n\n${(content?.content ?? []).map((c) => block(c, depth)).join("\n\n")}`;
    }
    case "table": {
      const rows = children.map((row) => (row.content ?? []).map((cell) => (cell.content ?? []).map((c) => block(c)).join(" ").replace(/\|/g, "\\|")));
      if (!rows.length) return "";
      const width = Math.max(...rows.map((r) => r.length));
      const line = (cells: string[]) => `| ${Array.from({ length: width }, (_, i) => cells[i] ?? "").join(" | ")} |`;
      return [line(rows[0]!), line(Array(width).fill("---")), ...rows.slice(1).map(line)].join("\n");
    }
    case "image":
      return `![${String(node.attrs?.alt ?? "image")}](${String(node.attrs?.src ?? "")})`;
    default:
      return children.map((c) => block(c, depth)).join("\n");
  }
}

export function pageToMarkdown(title: string, doc: unknown): string {
  const body = block((doc as DocNode) ?? { type: "doc" });
  return `# ${title || "Untitled"}\n\n${body}\n`;
}
