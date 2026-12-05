"use client";

import {
  ArrowDownNarrowWide,
  ArrowUpNarrowWide,
  ChevronDown,
  EyeOff,
  Loader2,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { OptionBadge } from "@/components/database/cells";
import { useDb } from "@/components/database/context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { optionsOf, type DbProperty, type PropertyType, type SelectOption } from "@/hooks/use-databases";
import { usePages } from "@/hooks/use-pages";
import { COLOR_NAMES, optionClass, PROPERTY_TYPES, typeIcon } from "@/lib/db-format";
import { cn } from "@/lib/utils";

type AIRun = { status: "running" | "done" | "failed"; done: number; total: number; failed?: number };

export function aiRun(prop: DbProperty): AIRun | null {
  return ((prop.config as { run?: AIRun }).run ?? null) as AIRun | null;
}

/** Picks a property type (and what that type needs: an AI instruction, a related database). */
function TypeFields({
  type,
  prompt,
  setPrompt,
  target,
  setTarget,
}: {
  type: PropertyType;
  prompt: string;
  setPrompt: (v: string) => void;
  target: string;
  setTarget: (v: string) => void;
}) {
  const { workspaceId } = useDb();
  const pages = usePages(workspaceId);
  const databases = (pages.data ?? []).filter((p) => p.kind === "database");
  if (type === "ai") {
    return (
      <div className="grid gap-1.5">
        <Label htmlFor="ai-prompt" className="text-xs">
          Instruction for each row
        </Label>
        <Textarea
          id="ai-prompt"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Summarize this paper in 2 sentences"
          className="min-h-16 text-sm"
        />
        <p className="text-muted-foreground text-xs">The AI reads the row&apos;s title, other columns and page text.</p>
      </div>
    );
  }
  if (type === "relation") {
    return (
      <div className="grid gap-1.5">
        <Label className="text-xs">Links to rows of</Label>
        <Select value={target} onValueChange={setTarget}>
          <SelectTrigger className="h-8" aria-label="Related database">
            <SelectValue placeholder="Choose a database" />
          </SelectTrigger>
          <SelectContent>
            {databases.map((d) => (
              <SelectItem key={d.id} value={d.id}>
                {d.title || "Untitled"}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    );
  }
  return null;
}

function TypeSelect({ value, onChange }: { value: PropertyType; onChange: (t: PropertyType) => void }) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as PropertyType)}>
      <SelectTrigger className="h-8" aria-label="Property type">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {PROPERTY_TYPES.map((t) => (
          <SelectItem key={t.type} value={t.type}>
            <t.icon className="size-3.5" /> {t.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** "+": add a column. */
export function AddPropertyButton({ afterId, className }: { afterId?: string; className?: string }) {
  const { mutations } = useDb();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [type, setType] = useState<PropertyType>("text");
  const [prompt, setPrompt] = useState("");
  const [target, setTarget] = useState("");

  function reset() {
    setName("");
    setType("text");
    setPrompt("");
    setTarget("");
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const label = name.trim() || PROPERTY_TYPES.find((t) => t.type === type)!.label;
    mutations.addProperty.mutate(
      {
        name: label,
        type,
        after_id: afterId ?? null,
        config: type === "ai" ? { prompt } : type === "relation" ? { database_id: target } : {},
      },
      {
        onSuccess: (p) => {
          setOpen(false);
          reset();
          if (p.type === "ai") toast.success("AI column added. Filling it in…");
        },
        onError: (error) => toast.error(error.message),
      },
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" aria-label="Add a property" title="Add a property" className={cn("text-muted-foreground hover:bg-muted grid place-items-center", className)}>
          <Plus className="size-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72">
        <form onSubmit={submit} className="grid gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="new-prop-name" className="text-xs">
              Name
            </Label>
            <Input id="new-prop-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Property name" className="h-8" />
          </div>
          <div className="grid gap-1.5">
            <Label className="text-xs">Type</Label>
            <TypeSelect value={type} onChange={setType} />
          </div>
          <TypeFields type={type} prompt={prompt} setPrompt={setPrompt} target={target} setTarget={setTarget} />
          <Button
            type="submit"
            size="sm"
            disabled={mutations.addProperty.isPending || (type === "ai" && !prompt.trim()) || (type === "relation" && !target)}
          >
            {mutations.addProperty.isPending && <Loader2 className="size-3.5 animate-spin" />} Add property
          </Button>
        </form>
      </PopoverContent>
    </Popover>
  );
}

function OptionsList({ prop }: { prop: DbProperty }) {
  const { mutations } = useDb();
  const [draft, setDraft] = useState<SelectOption[]>(optionsOf(prop));
  const [name, setName] = useState("");
  const save = (next: SelectOption[]) => {
    setDraft(next);
    mutations.updateProperty.mutate({ id: prop.id, config: { options: next } }, { onError: (e) => toast.error(e.message) });
  };
  return (
    <div className="grid gap-1.5">
      <Label className="text-xs">Options</Label>
      <ul className="grid max-h-48 gap-1 overflow-y-auto">
        {draft.map((o, i) => (
          <li key={o.id} className="flex items-center gap-1.5">
            <Popover>
              <PopoverTrigger asChild>
                <button type="button" aria-label={`Colour of ${o.name}`} className={cn("size-5 shrink-0 rounded", optionClass(o.color))} />
              </PopoverTrigger>
              <PopoverContent className="grid w-auto grid-cols-5 gap-1 p-2">
                {COLOR_NAMES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={c}
                    onClick={() => save(draft.map((d, j) => (j === i ? { ...d, color: c } : d)))}
                    className={cn("size-6 rounded", optionClass(c), o.color === c && "ring-ring ring-2")}
                  />
                ))}
              </PopoverContent>
            </Popover>
            <Input
              defaultValue={o.name}
              aria-label="Option name"
              className="h-7 text-sm"
              onBlur={(e) => {
                const v = e.target.value.trim();
                if (v && v !== o.name) save(draft.map((d, j) => (j === i ? { ...d, name: v } : d)));
              }}
            />
            <button type="button" aria-label={`Delete ${o.name}`} onClick={() => save(draft.filter((_, j) => j !== i))} className="text-muted-foreground hover:text-foreground">
              <X className="size-3.5" />
            </button>
          </li>
        ))}
      </ul>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          save([...draft, { id: Math.random().toString(16).slice(2, 10), name: name.trim(), color: COLOR_NAMES[draft.length % COLOR_NAMES.length]! }]);
          setName("");
        }}
      >
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Add an option" aria-label="New option" className="h-7 text-sm" />
      </form>
    </div>
  );
}

/** The column header: name, type icon, and its menu. */
export function PropertyHeader({
  prop,
  sort,
  onSort,
  onHide,
  className,
}: {
  prop: DbProperty;
  sort?: "asc" | "desc";
  onSort?: (direction: "asc" | "desc" | null) => void;
  onHide?: () => void;
  className?: string;
}) {
  const { editable, mutations } = useDb();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(prop.name);
  const [prompt, setPrompt] = useState(String((prop.config as { prompt?: string }).prompt ?? ""));
  const [target, setTarget] = useState(String((prop.config as { database_id?: string }).database_id ?? ""));
  const [pendingType, setPendingType] = useState<PropertyType | null>(null);
  const Icon = typeIcon(prop.type);
  const run = aiRun(prop);
  const running = run?.status === "running";

  function rename() {
    const v = name.trim();
    if (v && v !== prop.name) mutations.updateProperty.mutate({ id: prop.id, name: v }, { onError: (e) => toast.error(e.message) });
  }

  function changeType(type: PropertyType) {
    if (type === prop.type) return setPendingType(null);
    if (type === "ai" || type === "relation") return setPendingType(type); // these need settings first
    setPendingType(null);
    mutations.updateProperty.mutate({ id: prop.id, type }, { onError: (e) => toast.error(e.message) });
  }

  function fill(onlyMissing: boolean) {
    mutations.fill.mutate(
      { id: prop.id, onlyMissing },
      {
        onSuccess: ({ total }) => toast.success(total ? `Filling ${total} ${total === 1 ? "cell" : "cells"}…` : "Everything is up to date."),
        onError: (e) => toast.error(e.message),
      },
    );
  }

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) rename();
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn("hover:bg-muted text-muted-foreground flex min-w-0 items-center gap-1.5 text-left text-xs font-medium", className)}
          aria-label={`${prop.name} column options`}
        >
          <Icon className="size-3.5 shrink-0" />
          <span className="truncate">{prop.name}</span>
          {sort === "asc" && <ArrowUpNarrowWide className="size-3 shrink-0" aria-label="sorted ascending" />}
          {sort === "desc" && <ArrowDownNarrowWide className="size-3 shrink-0" aria-label="sorted descending" />}
          {running && run && (
            <span className="ml-auto inline-flex items-center gap-1 tabular-nums">
              <Loader2 className="size-3 animate-spin" />
              {run.done}/{run.total}
            </span>
          )}
          <ChevronDown className="ml-auto size-3 shrink-0 opacity-0 group-hover/th:opacity-100" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="grid w-72 gap-3">
        {editable && (
          <>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && rename()}
              aria-label="Property name"
              className="h-8"
            />
            <div className="grid gap-1.5">
              <Label className="text-xs">Type</Label>
              <TypeSelect value={pendingType ?? prop.type} onChange={changeType} />
            </div>
            {pendingType && (
              <div className="grid gap-2">
                <TypeFields type={pendingType} prompt={prompt} setPrompt={setPrompt} target={target} setTarget={setTarget} />
                <Button
                  size="sm"
                  disabled={(pendingType === "ai" && !prompt.trim()) || (pendingType === "relation" && !target)}
                  onClick={() =>
                    mutations.updateProperty.mutate(
                      { id: prop.id, type: pendingType, config: pendingType === "ai" ? { prompt } : { database_id: target } },
                      {
                        onSuccess: () => {
                          setPendingType(null);
                          if (pendingType === "ai") fill(true);
                        },
                        onError: (e) => toast.error(e.message),
                      },
                    )
                  }
                >
                  Change to {pendingType === "ai" ? "AI" : "relation"}
                </Button>
              </div>
            )}
            {(prop.type === "select" || prop.type === "multi_select") && <OptionsList prop={prop} />}
            {prop.type === "ai" && !pendingType && (
              <div className="grid gap-2">
                <TypeFields type="ai" prompt={prompt} setPrompt={setPrompt} target={target} setTarget={setTarget} />
                <div className="flex items-center justify-between">
                  <Label htmlFor={`auto-${prop.id}`} className="text-xs font-normal">
                    Refresh when a row changes
                  </Label>
                  <Switch
                    id={`auto-${prop.id}`}
                    checked={(prop.config as { auto_update?: boolean }).auto_update !== false}
                    onCheckedChange={(v) => mutations.updateProperty.mutate({ id: prop.id, config: { auto_update: v } })}
                  />
                </div>
                {prompt.trim() !== String((prop.config as { prompt?: string }).prompt ?? "") && (
                  <Button size="sm" variant="secondary" onClick={() => mutations.updateProperty.mutate({ id: prop.id, config: { prompt } }, { onSuccess: () => toast.success("Instruction saved. Refill the column to apply it.") })}>
                    Save instruction
                  </Button>
                )}
                {run && (
                  <p className="text-muted-foreground text-xs" aria-live="polite">
                    {running ? `Filling: ${run.done} of ${run.total}` : run.status === "failed" ? "The last run failed." : `Last run filled ${run.done} of ${run.total}.`}
                    {run.failed ? ` ${run.failed} failed.` : ""}
                  </p>
                )}
                <div className="grid grid-cols-2 gap-1.5">
                  <Button size="sm" variant="outline" disabled={running || mutations.fill.isPending} onClick={() => fill(true)}>
                    <Sparkles className="size-3.5" /> Fill empty
                  </Button>
                  <Button size="sm" variant="outline" disabled={running || mutations.fill.isPending} onClick={() => fill(false)}>
                    <RefreshCw className="size-3.5" /> Refill all
                  </Button>
                </div>
              </div>
            )}
            {prop.type === "relation" && (
              <p className="text-muted-foreground text-xs">Links to rows of another database. Click a cell to pick rows.</p>
            )}
          </>
        )}
        <div className="grid gap-0.5 border-t pt-2">
          {onSort && (
            <>
              <MenuButton icon={ArrowUpNarrowWide} label="Sort ascending" onClick={() => { onSort(sort === "asc" ? null : "asc"); setOpen(false); }} active={sort === "asc"} />
              <MenuButton icon={ArrowDownNarrowWide} label="Sort descending" onClick={() => { onSort(sort === "desc" ? null : "desc"); setOpen(false); }} active={sort === "desc"} />
            </>
          )}
          {onHide && <MenuButton icon={EyeOff} label="Hide in this view" onClick={() => { onHide(); setOpen(false); }} />}
          {editable && (
            <MenuButton
              icon={Trash2}
              label="Delete property"
              destructive
              onClick={() => {
                if (!window.confirm(`Delete “${prop.name}” and its values in every row?`)) return;
                mutations.deleteProperty.mutate(prop.id, { onError: (e) => toast.error(e.message) });
                setOpen(false);
              }}
            />
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function MenuButton({
  icon: Icon,
  label,
  onClick,
  active,
  destructive,
}: {
  icon: typeof Plus;
  label: string;
  onClick: () => void;
  active?: boolean;
  destructive?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "hover:bg-muted flex items-center gap-2 rounded px-2 py-1.5 text-left text-sm",
        active && "bg-muted",
        destructive && "text-destructive",
      )}
    >
      <Icon className="size-3.5" /> {label}
    </button>
  );
}

export { OptionBadge };
