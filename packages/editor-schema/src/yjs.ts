import type { JSONContent } from "@tiptap/core";
import type { Schema } from "@tiptap/pm/model";
import { prosemirrorJSONToYXmlFragment, yXmlFragmentToProseMirrorRootNode } from "@tiptap/y-tiptap";
import * as Y from "yjs";

import { pageSchema } from "./schema";

/** The Yjs XML fragment the editor's Collaboration extension binds to. */
export const COLLAB_FIELD = "default";

const EMPTY: JSONContent = { type: "doc", content: [{ type: "paragraph" }] };

function textOf(node: JSONContent): string {
  if (node.type === "text") return node.text ?? "";
  return (node.content ?? []).map(textOf).join(node.type === "paragraph" || node.type === "heading" ? "" : "\n");
}

/** The document with nodes and marks the schema doesn't know removed (their text kept where
 * possible). Returns a valid page document. */
export function sanitizePageDoc(doc: JSONContent | null | undefined, schema: Schema = pageSchema()): JSONContent {
  if (!doc || doc.type !== "doc") return EMPTY;
  const clean = (node: JSONContent): JSONContent | null => {
    if (!node.type || !schema.nodes[node.type]) return null;
    const out: JSONContent = { ...node };
    if (node.marks) out.marks = node.marks.filter((m) => Boolean(m.type && schema.marks[m.type]));
    if (node.content) {
      const kept: JSONContent[] = [];
      for (const child of node.content) {
        const c = clean(child);
        if (c) kept.push(c);
        else if (child.type !== "text") {
          // An unknown block: keep its text as a paragraph.
          const text = textOf(child).trim();
          if (text) kept.push({ type: "paragraph", content: [{ type: "text", text }] });
        }
      }
      out.content = kept;
    }
    return out;
  };
  const cleaned = clean(doc);
  if (!cleaned) return EMPTY;
  try {
    schema.nodeFromJSON(cleaned).check();
    return cleaned;
  } catch {
    // Content in a place the schema doesn't allow: fall back to the text, one paragraph per line.
    const lines = textOf(doc).split("\n").map((l) => l.trim()).filter(Boolean);
    return lines.length
      ? { type: "doc", content: lines.map((text) => ({ type: "paragraph", content: [{ type: "text", text }] })) }
      : EMPTY;
  }
}

/** A new Yjs document holding this page document. */
export function pageDocToYDoc(doc: JSONContent | null | undefined): Y.Doc {
  const ydoc = new Y.Doc();
  prosemirrorJSONToYXmlFragment(pageSchema(), sanitizePageDoc(doc), ydoc.getXmlFragment(COLLAB_FIELD));
  return ydoc;
}

/** The page document (Tiptap JSON) a Yjs document holds. */
export function yDocToPageDoc(ydoc: Y.Doc): JSONContent {
  const node = yXmlFragmentToProseMirrorRootNode(ydoc.getXmlFragment(COLLAB_FIELD), pageSchema());
  return node.toJSON() as JSONContent;
}
