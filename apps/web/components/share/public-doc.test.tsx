import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { PublicDoc, type DocNode } from "./public-doc";

const t = (text: string, marks?: DocNode["marks"]): DocNode => ({ type: "text", text, ...(marks ? { marks } : {}) });

describe("PublicDoc", () => {
  it("renders page blocks as static HTML", () => {
    const html = renderToStaticMarkup(
      <PublicDoc
        doc={{
          type: "doc",
          content: [
            { type: "heading", attrs: { level: 2 }, content: [t("Agenda")] },
            { type: "orderedList", attrs: { start: 1 }, content: [{ type: "listItem", content: [{ type: "paragraph", content: [t("Budget")] }] }] },
            { type: "taskList", content: [{ type: "taskItem", attrs: { checked: true }, content: [{ type: "paragraph", content: [t("Send notes")] }] }] },
            {
              type: "table",
              content: [
                {
                  type: "tableRow",
                  content: [
                    { type: "tableHeader", attrs: { colwidth: [150] }, content: [{ type: "paragraph", content: [t("Date")] }] },
                    { type: "tableCell", content: [{ type: "paragraph", content: [t("Friday")] }] },
                  ],
                },
              ],
            },
            { type: "image", attrs: { src: "https://storage.example/a.png", alt: "chart" } },
          ],
        }}
      />,
    );
    expect(html).toContain("<h2>");
    expect(html).toContain('<ol start="1">');
    expect(html).toContain('data-checked="true"');
    expect(html).toContain('<col style="width:150px"/>');
    expect(html).toContain("<th>");
    expect(html).toContain('src="https://storage.example/a.png"');
  });

  it("drops unsafe links and hides comment highlights", () => {
    const html = renderToStaticMarkup(
      <PublicDoc
        doc={{
          type: "doc",
          content: [
            {
              type: "paragraph",
              content: [
                t("bad", [{ type: "link", attrs: { href: "javascript:alert(1)" } }]),
                t("good", [{ type: "link", attrs: { href: "https://example.com" } }]),
                t("noted", [{ type: "comment", attrs: { threadId: "t-1" } }]),
              ],
            },
          ],
        }}
      />,
    );
    expect(html).not.toContain("javascript:");
    expect(html).toContain('href="https://example.com/"');
    expect(html).not.toContain("t-1");
    expect(html).toContain("noted");
  });
});
