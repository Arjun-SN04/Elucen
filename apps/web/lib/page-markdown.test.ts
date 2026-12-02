import { describe, expect, it } from "vitest";

import { pageToMarkdown } from "./page-markdown";
import { PAGE_TEMPLATES } from "./page-templates";

describe("pageToMarkdown", () => {
  it("converts headings, marks, lists, to-dos, quotes, code and tables", () => {
    const doc = {
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Plan" }] },
        {
          type: "paragraph",
          content: [
            { type: "text", text: "Bold", marks: [{ type: "bold" }] },
            { type: "text", text: " and " },
            { type: "mention", attrs: { id: "x", label: "Glossary" } },
          ],
        },
        { type: "taskList", content: [{ type: "taskItem", attrs: { checked: true }, content: [{ type: "paragraph", content: [{ type: "text", text: "Done" }] }] }] },
        { type: "codeBlock", attrs: { language: "py" }, content: [{ type: "text", text: "print(1)" }] },
        {
          type: "table",
          content: [
            { type: "tableRow", content: [{ type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "A" }] }] }] },
            { type: "tableRow", content: [{ type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "1" }] }] }] },
          ],
        },
      ],
    };
    const md = pageToMarkdown("Notes", doc);
    expect(md).toContain("# Notes");
    expect(md).toContain("## Plan");
    expect(md).toContain("**Bold** and @Glossary");
    expect(md).toContain("- [x] Done");
    expect(md).toContain("```py\nprint(1)\n```");
    expect(md).toContain("| A |\n| --- |\n| 1 |");
  });

  it("exports every template without errors", () => {
    for (const t of PAGE_TEMPLATES) expect(pageToMarkdown(t.title, t.doc)).toContain(`# ${t.title}`);
  });
});
