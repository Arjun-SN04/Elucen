"use client";

import { Loader2, Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { PageIcon } from "@/components/pages/page-icon";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { useCreateDatabase, useDatabaseTemplates } from "@/hooks/use-databases";
import { cn } from "@/lib/utils";

/** Create a database: from a built-in template, or described in words for AI to set up. */
export function NewDatabaseDialog({
  workspaceId,
  parentId,
  open,
  onOpenChange,
}: {
  workspaceId: string;
  parentId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const templates = useDatabaseTemplates(workspaceId, open);
  const create = useCreateDatabase(workspaceId);
  const [prompt, setPrompt] = useState("");
  const [picked, setPicked] = useState<string | null>(null);

  function go(body: { template?: string; prompt?: string }) {
    create.mutate(
      { parent_id: parentId, ...body },
      {
        onSuccess: (db) => {
          onOpenChange(false);
          setPrompt("");
          setPicked(null);
          router.push(`/w/${workspaceId}/pages/${db.page.id}`);
        },
        onError: (error) => toast.error(error.message),
      },
    );
  }

  const busy = create.isPending;
  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>New database</DialogTitle>
          <DialogDescription>Rows are pages with properties you can view as a table, board or calendar.</DialogDescription>
        </DialogHeader>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (prompt.trim().length >= 3) go({ prompt: prompt.trim() });
          }}
          className="grid gap-2"
        >
          <label htmlFor="db-prompt" className="flex items-center gap-1.5 text-sm font-medium">
            <Sparkles className="text-primary size-4" /> Describe it
          </label>
          <div className="flex gap-2">
            <Textarea
              id="db-prompt"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  if (prompt.trim().length >= 3) go({ prompt: prompt.trim() });
                }
              }}
              placeholder="A project tracker for a mobile app launch"
              className="min-h-10 flex-1 resize-none"
              disabled={busy}
            />
            <Button type="submit" disabled={busy || prompt.trim().length < 3} className="self-end">
              {busy && !picked ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />} Create
            </Button>
          </div>
        </form>

        <div className="text-muted-foreground flex items-center gap-3 text-xs">
          <span className="bg-border h-px flex-1" /> or start from a template <span className="bg-border h-px flex-1" />
        </div>

        <ul className="grid gap-2 sm:grid-cols-2">
          {(templates.data ?? []).map((t) => (
            <li key={t.id}>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setPicked(t.id);
                  go({ template: t.id });
                }}
                className={cn(
                  "hover:bg-muted/60 flex h-full w-full items-start gap-3 rounded-lg border p-3 text-left transition-colors disabled:opacity-60",
                  picked === t.id && "ring-ring ring-2",
                )}
              >
                <span className="bg-muted grid size-8 shrink-0 place-items-center rounded-md">
                  {busy && picked === t.id ? <Loader2 className="size-4 animate-spin" /> : <PageIcon icon={t.icon} className="size-4" />}
                </span>
                <span>
                  <span className="block text-sm font-medium">{t.name}</span>
                  <span className="text-muted-foreground block text-xs">{t.description}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
