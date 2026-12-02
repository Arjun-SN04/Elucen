"use client";

import { History, RotateCcw, Save } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { AnswerMarkdown } from "@/components/chat/answer-markdown";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { fetchVersion, useRestoreVersion, useSaveVersion, useVersions } from "@/hooks/use-pages";
import { pageToMarkdown } from "@/lib/page-markdown";
import { cn } from "@/lib/utils";

const REASONS: Record<string, string> = {
  auto: "Autosaved",
  manual: "Saved version",
  restore: "Before a restore",
  ai_edit: "Before an AI edit",
};
const when = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

/** A side panel listing a page's versions, with a preview and a restore button. */
export function VersionHistory({
  workspaceId,
  pageId,
  open,
  onOpenChange,
  canRestore,
  onRestored,
}: {
  workspaceId: string;
  pageId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  canRestore: boolean;
  onRestored: () => void;
}) {
  const versions = useVersions(workspaceId, pageId, open);
  const save = useSaveVersion(workspaceId, pageId);
  const restore = useRestoreVersion(workspaceId, pageId);
  const [selected, setSelected] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ id: string; markdown: string } | null>(null);

  async function select(id: string) {
    setSelected(id);
    setPreview(null);
    try {
      const v = await fetchVersion(workspaceId, pageId, id);
      setPreview({ id, markdown: pageToMarkdown(v.title, v.doc) });
    } catch {
      toast.error("Couldn't load that version.");
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex w-full flex-col gap-0 p-0 sm:max-w-2xl">
        <SheetHeader className="border-b">
          <SheetTitle className="flex items-center gap-2">
            <History className="size-4" /> Version history
          </SheetTitle>
          <SheetDescription>Versions are kept automatically as you edit. Restoring keeps the current state too.</SheetDescription>
        </SheetHeader>
        <div className="grid min-h-0 flex-1 grid-cols-[14rem_1fr]">
          <div className="min-h-0 overflow-y-auto border-r p-2">
            {canRestore && (
              <Button
                variant="outline"
                size="sm"
                className="mb-2 w-full"
                disabled={save.isPending}
                onClick={() => save.mutate(undefined, { onSuccess: () => toast.success("Version saved") })}
              >
                <Save className="size-3.5" /> Save a version now
              </Button>
            )}
            {versions.isPending ? (
              <div className="grid gap-1.5">
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} className="h-12" />
                ))}
              </div>
            ) : (versions.data ?? []).length === 0 ? (
              <p className="text-muted-foreground p-2 text-sm">No versions yet. They appear as you edit.</p>
            ) : (
              <ul className="grid gap-0.5">
                {(versions.data ?? []).map((v) => (
                  <li key={v.id}>
                    <button
                      type="button"
                      onClick={() => void select(v.id)}
                      className={cn("hover:bg-muted w-full rounded-md px-2.5 py-2 text-left", selected === v.id && "bg-muted")}
                    >
                      <span className="block text-sm font-medium">{when.format(new Date(v.created_at))}</span>
                      <span className="text-muted-foreground block text-xs">{REASONS[v.reason] ?? v.reason}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="flex min-h-0 flex-col">
            <div className="min-h-0 flex-1 overflow-y-auto p-6">
              {!selected ? (
                <p className="text-muted-foreground text-sm">Choose a version to preview it.</p>
              ) : !preview ? (
                <Skeleton className="h-40" />
              ) : (
                <AnswerMarkdown text={preview.markdown} citations={[]} />
              )}
            </div>
            {selected && canRestore && (
              <div className="flex justify-end border-t p-3">
                <Button
                  disabled={restore.isPending || !preview}
                  onClick={() =>
                    restore.mutate(selected, {
                      onSuccess: () => {
                        onOpenChange(false);
                        onRestored();
                      },
                      onError: (error) => toast.error(error.message),
                    })
                  }
                >
                  <RotateCcw className="size-4" /> {restore.isPending ? "Restoring…" : "Restore this version"}
                </Button>
              </div>
            )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
