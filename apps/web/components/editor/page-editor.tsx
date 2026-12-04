"use client";

import { COLLAB_FIELD, CommentMark, PageMentionNode } from "@elucen/editor-schema";
import type { HocuspocusProvider } from "@hocuspocus/provider";
import Collaboration from "@tiptap/extension-collaboration";
import CollaborationCaret from "@tiptap/extension-collaboration-caret";
import { Details, DetailsContent, DetailsSummary } from "@tiptap/extension-details";
import { DragHandle } from "@tiptap/extension-drag-handle-react";
import CodeBlockLowlight from "@tiptap/extension-code-block-lowlight";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { TableKit } from "@tiptap/extension-table";
import { Placeholder } from "@tiptap/extensions";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import { Markdown } from "@tiptap/markdown";
import StarterKit from "@tiptap/starter-kit";
import { GripVertical } from "lucide-react";
import { common, createLowlight } from "lowlight";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef } from "react";
import { toast } from "sonner";
import type * as Y from "yjs";

import { Callout, PageImage } from "@/components/editor/nodes";
import { SlashCommands, type SlashHandlers } from "@/components/editor/slash-command";
import { suggestionRenderer, type SuggestionItem } from "@/components/editor/suggestion-list";
import { savePageContent, uploadPageAsset, type PageDoc, type PageItem } from "@/hooks/use-pages";
import { pageIcon } from "@/lib/page-icons";

const lowlight = createLowlight(common);
const SAVE_DELAY_MS = 800;

export type SaveState = "saved" | "saving" | "unsaved" | "error";

/** A live editing session: the shared document, its connection, and how you appear to others. */
export interface EditorCollab {
  provider: HocuspocusProvider;
  ydoc: Y.Doc;
  user: { name: string; color: string };
}

async function insertImages(editor: Editor, workspaceId: string, files: File[], pos?: number) {
  for (const file of files.filter((f) => f.type.startsWith("image/"))) {
    if (file.size > 10 * 1024 * 1024) {
      toast.error(`${file.name} is larger than 10 MB.`);
      continue;
    }
    try {
      const key = await uploadPageAsset(workspaceId, file);
      const node = { type: "image", attrs: { assetKey: key, alt: file.name } };
      if (pos !== undefined) editor.chain().focus().insertContentAt(pos, node).run();
      else editor.chain().focus().insertContent(node).run();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The image upload failed.");
    }
  }
}

export function PageEditor({
  workspaceId,
  pageId,
  initialDoc,
  pages,
  editable,
  onSaveState,
  onReady,
  slash,
  collab,
  onCommentClick,
}: {
  workspaceId: string;
  pageId: string;
  initialDoc: PageDoc;
  /** Pages that can be @mentioned. */
  pages: PageItem[];
  editable: boolean;
  onSaveState?: (state: SaveState) => void;
  onReady?: (editor: Editor) => void;
  slash?: Omit<SlashHandlers, "pickImage">;
  /** Live editing: the document comes from (and is saved by) the collaboration server. */
  collab?: EditorCollab | null;
  /** Clicking commented text opens its thread. */
  onCommentClick?: (threadId: string) => void;
}) {
  const router = useRouter();
  const pagesRef = useRef(pages);
  pagesRef.current = pages;
  const fileInput = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<PageDoc | null>(null);
  // The document as loaded (null until the editor has settled; "" once the user has edited).
  const baseline = useRef<string | null>(null);
  const saveStateRef = useRef(onSaveState);
  saveStateRef.current = onSaveState;

  async function flush() {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const doc = pending.current;
    if (!doc) return;
    pending.current = null;
    saveStateRef.current?.("saving");
    try {
      await savePageContent(workspaceId, pageId, doc);
      saveStateRef.current?.(pending.current ? "unsaved" : "saved");
    } catch {
      pending.current = pending.current ?? doc;
      saveStateRef.current?.("error");
    }
  }

  const extensions = useMemo(
    () => [
      // With live editing, undo history comes from the shared document (per person).
      StarterKit.configure({
        codeBlock: false,
        link: { openOnClick: false, autolink: true },
        ...(collab ? { undoRedo: false as const } : {}),
      }),
      CommentMark,
      ...(collab
        ? [
            Collaboration.configure({ document: collab.ydoc, field: COLLAB_FIELD }),
            CollaborationCaret.configure({ provider: collab.provider, user: collab.user }),
          ]
        : []),
      Placeholder.configure({
        includeChildren: true,
        placeholder: ({ editor, node, pos }) => {
          if (node.type.name === "heading") return `Heading ${node.attrs.level}`;
          const parent = editor.state.doc.resolve(pos).parent.type.name;
          if (parent === "taskItem") return "To-do";
          if (parent === "listItem") return "List item";
          if (parent === "tableCell" || parent === "tableHeader") return "";
          return "Write something, or type “/” for commands…";
        },
      }),
      TaskList,
      TaskItem.configure({ nested: true }),
      TableKit.configure({ table: { resizable: true } }),
      Details.configure({ persist: true, HTMLAttributes: { class: "details" } }),
      DetailsSummary,
      DetailsContent,
      CodeBlockLowlight.configure({ lowlight, defaultLanguage: "plaintext" }),
      Callout,
      PageImage.configure({ workspaceId }),
      // Lets AI output (Markdown) be inserted as real blocks.
      Markdown,
      PageMentionNode.configure({
        HTMLAttributes: { class: "page-mention" },
        renderText: ({ node }) => `@${node.attrs.label ?? "page"}`,
        suggestion: {
          char: "@",
          items: ({ query }): SuggestionItem[] =>
            pagesRef.current
              .filter((p) => p.id !== pageId && (p.title || "Untitled").toLowerCase().includes(query.toLowerCase()))
              .slice(0, 8)
              .map((p) => ({ id: p.id, title: p.title || "Untitled", icon: pageIcon(p.icon), description: "Link to page" })),
          command: ({ editor, range, props }) => {
            const item = props as unknown as SuggestionItem;
            editor
              .chain()
              .focus()
              .insertContentAt(range, [
                { type: "mention", attrs: { id: item.id, label: item.title, kind: "page" } },
                { type: "text", text: " " },
              ])
              .run();
          },
          render: suggestionRenderer("No pages match") as never,
        },
      }),
      SlashCommands.configure({
        handlers: { ...slash, pickImage: () => fileInput.current?.click() },
      }),
    ],
    // The editor is created once per page; handlers read refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [workspaceId, pageId, collab?.ydoc],
  );

  const editor = useEditor(
    {
      extensions,
      // A live document fills in from the collaboration server instead.
      content: collab ? undefined : initialDoc,
      editable,
      immediatelyRender: false,
      editorProps: {
        attributes: { class: "page-editor focus:outline-none", "aria-label": "Page content" },
        handlePaste: (_view, event) => {
          const files = Array.from(event.clipboardData?.files ?? []);
          if (!files.some((f) => f.type.startsWith("image/")) || !editorRef.current) return false;
          void insertImages(editorRef.current, workspaceId, files);
          return true;
        },
        handleDrop: (view, event) => {
          const files = Array.from(event.dataTransfer?.files ?? []);
          if (!files.some((f) => f.type.startsWith("image/")) || !editorRef.current) return false;
          const pos = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
          void insertImages(editorRef.current, workspaceId, files, pos);
          return true;
        },
      },
      onCreate: ({ editor }) => {
        // The editor tidies the document as it loads (for example adding a trailing paragraph);
        // remember the settled document so that isn't mistaken for an edit and saved.
        setTimeout(() => {
          baseline.current = JSON.stringify(editor.getJSON());
        }, 0);
      },
      onUpdate: ({ editor }) => {
        if (collab) return; // the collaboration server saves
        const json = editor.getJSON();
        if (baseline.current === null || JSON.stringify(json) === baseline.current) return;
        baseline.current = "";
        pending.current = json;
        saveStateRef.current?.("unsaved");
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => void flush(), SAVE_DELAY_MS);
      },
    },
    [pageId, collab?.ydoc],
  );
  const editorRef = useRef<Editor | null>(null);
  editorRef.current = editor;

  useEffect(() => {
    if (editor) onReady?.(editor);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor]);

  useEffect(() => {
    editor?.setEditable(editable);
  }, [editor, editable]);

  // Save on leave (route change, tab close).
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!pending.current) return;
      void flush();
      e.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      void flush();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageId]);

  if (!editor) return <div className="bg-muted/40 h-40 animate-pulse rounded-lg" />;

  return (
    <div
      className="relative"
      onClick={(e) => {
        const target = e.target as HTMLElement;
        const id = target.closest<HTMLElement>(".page-mention")?.dataset.id;
        if (id) {
          router.push(`/w/${workspaceId}/pages/${id}`);
          return;
        }
        const thread = target.closest<HTMLElement>(".comment-mark")?.dataset.threadId;
        if (thread) onCommentClick?.(thread);
      }}
    >
      {editable && (
        <DragHandle editor={editor}>
          <div
            className="text-muted-foreground hover:bg-muted grid h-6 w-5 cursor-grab place-items-center rounded active:cursor-grabbing"
            title="Drag to move"
          >
            <GripVertical className="size-4" />
          </div>
        </DragHandle>
      )}
      <EditorContent editor={editor} />
      <input
        ref={fileInput}
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp"
        hidden
        onChange={(e) => {
          void insertImages(editor, workspaceId, Array.from(e.target.files ?? []));
          e.target.value = "";
        }}
      />
    </div>
  );
}
