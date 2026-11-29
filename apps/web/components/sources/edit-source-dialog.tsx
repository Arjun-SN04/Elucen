"use client";

import { Tag, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useUpdateSource, type Source } from "@/hooks/use-sources";

const MAX_TAGS = 10;

export function normalizeTag(tag: string): string {
  return tag.trim().toLowerCase().replace(/\s+/g, " ").slice(0, 32);
}

/** A small pill for a source tag. */
export function TagPill({ tag, onRemove, active }: { tag: string; onRemove?: () => void; active?: boolean }) {
  return (
    <span
      className={
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs " +
        (active ? "border-foreground/40 bg-muted text-foreground" : "text-muted-foreground")
      }
    >
      <Tag className="size-3" aria-hidden />
      {tag}
      {onRemove && (
        <button type="button" onClick={onRemove} className="hover:text-foreground -mr-0.5 rounded" aria-label={`Remove tag ${tag}`}>
          <X className="size-3" />
        </button>
      )}
    </span>
  );
}

/** Rename a source and edit its tags. `knownTags` are offered as suggestions. */
export function EditSourceDialog({
  workspaceId,
  source,
  knownTags = [],
  onOpenChange,
}: {
  workspaceId: string;
  source: Source | null;
  knownTags?: string[];
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={!!source} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {source && (
          <EditForm key={source.id} workspaceId={workspaceId} source={source} knownTags={knownTags} onDone={() => onOpenChange(false)} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function EditForm({
  workspaceId,
  source,
  knownTags,
  onDone,
}: {
  workspaceId: string;
  source: Source;
  knownTags: string[];
  onDone: () => void;
}) {
  const update = useUpdateSource(workspaceId);
  const [title, setTitle] = useState(source.title);
  const [tags, setTags] = useState<string[]>(source.tags ?? []);
  const [draft, setDraft] = useState("");
  const suggestions = knownTags.filter((t) => !tags.includes(t) && t.includes(normalizeTag(draft))).slice(0, 6);

  function addTag(value: string) {
    const tag = normalizeTag(value);
    if (!tag || tags.includes(tag) || tags.length >= MAX_TAGS) return;
    setTags([...tags, tag]);
    setDraft("");
  }

  async function save() {
    try {
      await update.mutateAsync({
        sourceId: source.id,
        ...(title.trim() && title.trim() !== source.title ? { title: title.trim() } : {}),
        tags,
      });
      toast.success("Source updated");
      onDone();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't save changes.");
    }
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      className="grid gap-5"
    >
      <DialogHeader>
        <DialogTitle>Edit source</DialogTitle>
        <DialogDescription>Rename it, or add tags to group and filter your sources.</DialogDescription>
      </DialogHeader>
      <Field>
        <FieldLabel htmlFor="source-title">Name</FieldLabel>
        <Input id="source-title" value={title} maxLength={500} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      <Field>
        <FieldLabel htmlFor="source-tag">Tags</FieldLabel>
        {tags.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {tags.map((t) => (
              <TagPill key={t} tag={t} onRemove={() => setTags(tags.filter((x) => x !== t))} />
            ))}
          </div>
        )}
        <Input
          id="source-tag"
          value={draft}
          maxLength={32}
          disabled={tags.length >= MAX_TAGS}
          placeholder={tags.length >= MAX_TAGS ? "Up to 10 tags" : "Type a tag and press Enter"}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === ",") {
              e.preventDefault();
              addTag(draft);
            } else if (e.key === "Backspace" && !draft && tags.length) {
              setTags(tags.slice(0, -1));
            }
          }}
        />
        {suggestions.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {suggestions.map((t) => (
              <button key={t} type="button" onClick={() => addTag(t)} className="hover:bg-muted rounded-full">
                <TagPill tag={`+ ${t}`} />
              </button>
            ))}
          </div>
        )}
        <FieldDescription>Tags are shared with everyone in the workspace.</FieldDescription>
      </Field>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={update.isPending || !title.trim()}>
          {update.isPending ? "Saving…" : "Save"}
        </Button>
      </DialogFooter>
    </form>
  );
}
