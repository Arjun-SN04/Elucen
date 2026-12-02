"use client";

import { mergeAttributes, Node } from "@tiptap/core";
import Image from "@tiptap/extension-image";
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import {
  BookOpen,
  CalendarDays,
  CircleCheck,
  CircleHelp,
  ImageOff,
  Info,
  Lightbulb,
  Pin,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useState } from "react";

import { pageAssetUrl } from "@/hooks/use-pages";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    callout: {
      setCallout: () => ReturnType;
    };
  }
}

/** Callout icons, cycled by clicking. The attribute keeps its old name ("emoji") so existing
 * documents still load; older emoji values map to the closest icon. */
export const CALLOUT_ICONS: Record<string, LucideIcon> = {
  idea: Lightbulb,
  info: Info,
  warning: TriangleAlert,
  success: CircleCheck,
  pin: Pin,
  question: CircleHelp,
  calendar: CalendarDays,
  book: BookOpen,
};
const CALLOUT_ORDER = Object.keys(CALLOUT_ICONS);
const LEGACY: Record<string, string> = { "💡": "idea", "📌": "pin", "⚠️": "warning", "✅": "success", "❗": "warning", "📝": "info", "📅": "calendar", "❓": "question", "📚": "book" };

export function calloutKey(value: unknown): string {
  const v = String(value ?? "idea");
  return CALLOUT_ICONS[v] ? v : (LEGACY[v] ?? "idea");
}

function CalloutView({ node, updateAttributes, editor }: NodeViewProps) {
  const key = calloutKey(node.attrs.emoji);
  const Icon = CALLOUT_ICONS[key]!;
  return (
    <NodeViewWrapper className="callout my-2 flex gap-3 rounded-lg border bg-muted/40 px-4 py-3">
      <button
        type="button"
        contentEditable={false}
        disabled={!editor.isEditable}
        className="text-muted-foreground hover:text-foreground mt-1 h-5 shrink-0"
        title="Change icon"
        onClick={() => updateAttributes({ emoji: CALLOUT_ORDER[(CALLOUT_ORDER.indexOf(key) + 1) % CALLOUT_ORDER.length] })}
      >
        <Icon className="size-[18px]" strokeWidth={1.75} />
      </button>
      <NodeViewContent className="min-w-0 flex-1" />
    </NodeViewWrapper>
  );
}

/** A highlighted box with an emoji (click it to cycle). */
export const Callout = Node.create({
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
  addNodeView() {
    return ReactNodeViewRenderer(CalloutView);
  },
  addCommands() {
    return {
      setCallout:
        () =>
        ({ commands }) =>
          commands.wrapIn(this.name),
    };
  },
});

function ImageView({ node, selected, extension }: NodeViewProps) {
  const key = node.attrs.assetKey as string | null;
  const workspaceId = (extension.options as { workspaceId: string }).workspaceId;
  const [src, setSrc] = useState<string | null>(key ? null : (node.attrs.src as string | null));
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    pageAssetUrl(workspaceId, key)
      .then((url) => !cancelled && setSrc(url))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [key, workspaceId]);

  return (
    <NodeViewWrapper className="my-3" data-drag-handle>
      {failed ? (
        <div className="text-muted-foreground flex items-center gap-2 rounded-lg border border-dashed p-6 text-sm">
          <ImageOff className="size-4" /> This image couldn&apos;t be loaded.
        </div>
      ) : src ? (
        // eslint-disable-next-line @next/next/no-img-element -- presigned storage URL
        <img
          src={src}
          alt={(node.attrs.alt as string) ?? ""}
          className={`mx-auto max-h-[36rem] rounded-lg ${selected ? "ring-ring ring-2" : ""}`}
        />
      ) : (
        <div className="bg-muted h-48 animate-pulse rounded-lg" />
      )}
    </NodeViewWrapper>
  );
}

/** Images stored in the workspace's bucket: the document keeps the storage key, and the
 * view fetches a short-lived URL to show it. */
export const PageImage = Image.extend<{ workspaceId: string }>({
  addOptions() {
    return { ...this.parent?.(), workspaceId: "" };
  },
  addAttributes() {
    return { ...this.parent?.(), assetKey: { default: null } };
  },
  addNodeView() {
    return ReactNodeViewRenderer(ImageView);
  },
});
