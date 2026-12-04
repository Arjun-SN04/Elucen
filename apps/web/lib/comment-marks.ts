import type { Editor } from "@tiptap/react";

/** A new id for a comment thread's anchor (the comment mark's threadId). */
export function newThreadId(): string {
  return `t-${crypto.randomUUID()}`;
}

/** Mark the current selection as commented by this thread. */
export function addCommentMark(editor: Editor, threadId: string): boolean {
  if (editor.state.selection.empty) return false;
  return editor.chain().setMark("comment", { threadId }).run();
}

/** Remove a thread's highlight from the page (e.g. the thread was deleted or never posted). */
export function removeCommentMark(editor: Editor, threadId: string): void {
  const type = editor.schema.marks.comment;
  if (!type || !editor.isEditable) return;
  const { tr } = editor.state;
  editor.state.doc.descendants((node, pos) => {
    for (const mark of node.marks) {
      if (mark.type === type && mark.attrs.threadId === threadId) tr.removeMark(pos, pos + node.nodeSize, mark);
    }
  });
  if (tr.docChanged) editor.view.dispatch(tr);
}

/** Thread ids that still have highlighted text in the page. */
export function anchoredThreads(editor: Editor): Set<string> {
  const ids = new Set<string>();
  const type = editor.schema.marks.comment;
  editor.state.doc.descendants((node) => {
    for (const mark of node.marks) if (mark.type === type && mark.attrs.threadId) ids.add(String(mark.attrs.threadId));
  });
  return ids;
}

/** Scroll the thread's highlighted text into view. */
export function scrollToThread(threadId: string): void {
  const el = document.querySelector(`.comment-mark[data-thread-id="${CSS.escape(threadId)}"]`);
  el?.scrollIntoView({ behavior: "smooth", block: "center" });
}
