"use client";

import { mergeAttributes, Node } from "@tiptap/core";
import Image from "@tiptap/extension-image";
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import { ImageOff } from "lucide-react";
import { useEffect, useState } from "react";

import { pageAssetUrl } from "@/hooks/use-pages";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    callout: {
      setCallout: () => ReturnType;
    };
  }
}

const CALLOUT_EMOJI = ["💡", "📌", "⚠️", "✅", "❗", "📝"];

function CalloutView({ node, updateAttributes, editor }: NodeViewProps) {
  const emoji = String(node.attrs.emoji || "💡");
  return (
    <NodeViewWrapper className="callout my-2 flex gap-3 rounded-lg border bg-muted/40 px-4 py-3">
      <button
        type="button"
        contentEditable={false}
        disabled={!editor.isEditable}
        className="mt-0.5 h-6 shrink-0 text-lg leading-6"
        title="Change icon"
        onClick={() =>
          updateAttributes({ emoji: CALLOUT_EMOJI[(CALLOUT_EMOJI.indexOf(emoji) + 1) % CALLOUT_EMOJI.length] })
        }
      >
        {emoji}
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
    return { emoji: { default: "💡" } };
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
