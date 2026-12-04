import type { JSONContent } from "@tiptap/core";
import { describe, expect, it } from "vitest";
import * as Y from "yjs";

import { pageDocToYDoc, sanitizePageDoc, yDocToPageDoc } from "./index";

const t = (text: string, marks?: JSONContent["marks"]): JSONContent => ({ type: "text", text, ...(marks ? { marks } : {}) });
const p = (...content: JSONContent[]): JSONContent => ({ type: "paragraph", content });

const everything: JSONContent = {
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 2 }, content: [t("Agenda")] },
    p(t("Bold", [{ type: "bold" }]), t(" and "), t("commented", [{ type: "comment", attrs: { threadId: "thread-1" } }])),
    { type: "orderedList", attrs: { start: 1, type: null }, content: [{ type: "listItem", content: [p(t("One"))] }] },
    { type: "taskList", content: [{ type: "taskItem", attrs: { checked: true }, content: [p(t("Done"))] }] },
    { type: "callout", attrs: { emoji: "calendar" }, content: [p(t("Date"))] },
    {
      type: "table",
      content: [
        {
          type: "tableRow",
          content: [
            { type: "tableHeader", attrs: { colspan: 1, rowspan: 1, colwidth: [150] }, content: [p(t("Date"))] },
            { type: "tableCell", attrs: { colspan: 1, rowspan: 1, colwidth: null }, content: [p()] },
          ],
        },
      ],
    },
    { type: "image", attrs: { src: null, alt: "chart", title: null, assetKey: "workspaces/w/page-assets/a.png" } },
    p({ type: "mention", attrs: { id: "page-1", label: "Plan", kind: "page" } }),
    { type: "codeBlock", attrs: { language: "python" }, content: [t("print(1)")] },
  ],
};

function nodeTypes(doc: JSONContent, out = new Set<string>()): Set<string> {
  if (doc.type) out.add(doc.type);
  for (const m of doc.marks ?? []) out.add(`mark:${m.type}`);
  for (const c of doc.content ?? []) nodeTypes(c, out);
  return out;
}

describe("page documents and Yjs", () => {
  it("round-trips every node and mark the editor uses", () => {
    const back = yDocToPageDoc(pageDocToYDoc(everything));
    expect(nodeTypes(back)).toEqual(nodeTypes(everything));
    expect(JSON.stringify(back)).toContain('"assetKey":"workspaces/w/page-assets/a.png"');
    expect(JSON.stringify(back)).toContain('"threadId":"thread-1"');
    expect(JSON.stringify(back)).toContain('"colwidth":[150]');
  });

  it("survives a Yjs update round trip (what the server stores)", () => {
    const update = Y.encodeStateAsUpdate(pageDocToYDoc(everything));
    const restored = new Y.Doc();
    Y.applyUpdate(restored, update);
    expect(yDocToPageDoc(restored)).toEqual(yDocToPageDoc(pageDocToYDoc(everything)));
  });

  it("drops unknown nodes and marks but keeps their text", () => {
    const doc: JSONContent = {
      type: "doc",
      content: [
        p(t("kept", [{ type: "sparkle" }])),
        { type: "fancyWidget", content: [p(t("inner text"))] },
      ],
    };
    expect(sanitizePageDoc(doc)).toEqual({
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "kept", marks: [] }] }, p(t("inner text"))],
    });
    expect(sanitizePageDoc(null)).toEqual({ type: "doc", content: [{ type: "paragraph" }] });
    // Empty documents still convert.
    expect(yDocToPageDoc(pageDocToYDoc(undefined))).toEqual({ type: "doc", content: [{ type: "paragraph" }] });
  });
});
