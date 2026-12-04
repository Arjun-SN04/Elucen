/**
 * The page document schema: every node and mark the editor can produce, without editor
 * views or behaviour. The web editor extends these (React views, commands, suggestions);
 * the collaboration server uses them as they are to convert between Tiptap JSON and Yjs.
 * Both must agree, or documents lose content when converted.
 */
import { getSchema, Mark, mergeAttributes, Node, type Extensions } from "@tiptap/core";
import { Details, DetailsContent, DetailsSummary } from "@tiptap/extension-details";
import Image from "@tiptap/extension-image";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import Mention from "@tiptap/extension-mention";
import { TableKit } from "@tiptap/extension-table";
import type { Schema } from "@tiptap/pm/model";
import StarterKit from "@tiptap/starter-kit";

/** A highlighted box with an icon. The attribute keeps its old name ("emoji") so existing
 * documents still load; it now holds an icon name. */
export const CalloutNode = Node.create({
  name: "callout",
  group: "block",
  content: "block+",
  defining: true,
  addAttributes() {
    return { emoji: { default: "idea" } };
  },
  parseHTML() {
    return [{ tag: "div[data-callout]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-callout": "" }), 0];
  },
});

/** Images stored in the workspace's bucket: the document keeps the storage key (`assetKey`). */
export const PageImageNode = Image.extend({
  addAttributes() {
    return { ...this.parent?.(), assetKey: { default: null } };
  },
});

/** An @mention of a page. */
export const PageMentionNode = Mention.extend({
  addAttributes() {
    return { ...this.parent?.(), kind: { default: "page" } };
  },
});

/** Text with a comment thread on it. `threadId` is the thread's anchor id in the API. */
export const CommentMark = Mark.create({
  name: "comment",
  // Typing at the edge of commented text doesn't extend the comment.
  inclusive: false,
  // Text can carry several threads.
  excludes: "",
  addAttributes() {
    return {
      threadId: {
        default: null,
        parseHTML: (el) => el.getAttribute("data-thread-id"),
        renderHTML: (attrs) => ({ "data-thread-id": attrs.threadId as string | null }),
      },
    };
  },
  parseHTML() {
    return [{ tag: "span[data-thread-id]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["span", mergeAttributes(HTMLAttributes, { class: "comment-mark" }), 0];
  },
});

/** The schema extensions. The editor adds behaviour on top; nothing here may change the schema
 * differently from it (same node and mark names and attributes). */
export function schemaExtensions(): Extensions {
  return [
    StarterKit.configure({ link: { openOnClick: false }, undoRedo: false, trailingNode: false }),
    TaskList,
    TaskItem.configure({ nested: true }),
    TableKit,
    Details.configure({ persist: true }),
    DetailsSummary,
    DetailsContent,
    CalloutNode,
    PageImageNode,
    PageMentionNode,
    CommentMark,
  ];
}

let cached: Schema | null = null;

/** The ProseMirror schema for page documents. */
export function pageSchema(): Schema {
  cached ??= getSchema(schemaExtensions());
  return cached;
}
