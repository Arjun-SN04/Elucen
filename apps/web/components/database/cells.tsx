"use client";

import { Check, ExternalLink, Loader2, Plus, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { useDb } from "@/components/database/context";
import { PageIcon } from "@/components/pages/page-icon";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { optionsOf, useRows, type DbProperty, type DbRow } from "@/hooks/use-databases";
import { formatDate, formatNumber, optionClass } from "@/lib/db-format";
import { cn } from "@/lib/utils";

type Value = unknown;

export function OptionBadge({ name, color, className }: { name: string; color?: string; className?: string }) {
  return (
    <span className={cn("inline-flex max-w-full items-center truncate rounded px-1.5 py-0.5 text-xs leading-4", optionClass(color), className)}>
      {name}
    </span>
  );
}

function PersonChip({ id }: { id: string }) {
  const { people } = useDb();
  const person = people.get(id);
  const name = person?.name ?? "Former member";
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 text-sm">
      <Avatar className="size-5">
        {person?.image && <AvatarImage src={person.image} alt="" />}
        <AvatarFallback className="text-[10px]">{name.slice(0, 1).toUpperCase()}</AvatarFallback>
      </Avatar>
      <span className="truncate">{name}</span>
    </span>
  );
}

function aiRunning(prop: DbProperty): boolean {
  return (prop.config as { run?: { status?: string } }).run?.status === "running";
}

/** A value shown read-only (table cells, cards, calendar items). */
export function CellDisplay({ prop, row, compact = false }: { prop: DbProperty; row: DbRow; compact?: boolean }) {
  const { workspaceId, pages } = useDb();
  const value = row.values[prop.id] as Value;
  const empty = value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0);

  if (prop.type === "checkbox") return null; // rendered as a live checkbox
  if (prop.type === "ai") {
    const error = row.ai_errors[prop.id];
    if (empty && aiRunning(prop)) {
      return (
        <span className="text-muted-foreground inline-flex items-center gap-1.5 text-xs">
          <Loader2 className="size-3 animate-spin" /> Filling…
        </span>
      );
    }
    if (empty && error) {
      return (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="text-destructive text-xs">Couldn&apos;t fill</span>
          </TooltipTrigger>
          <TooltipContent>{error}</TooltipContent>
        </Tooltip>
      );
    }
  }
  if (empty) return null;

  switch (prop.type) {
    case "number":
      return <span className="tabular-nums">{formatNumber(Number(value), (prop.config as { format?: string }).format)}</span>;
    case "select": {
      const opt = optionsOf(prop).find((o) => o.id === value);
      return opt ? <OptionBadge name={opt.name} color={opt.color} /> : null;
    }
    case "multi_select": {
      const opts = optionsOf(prop);
      return (
        <span className={cn("flex gap-1", compact ? "flex-wrap" : "flex-nowrap overflow-hidden")}>
          {(value as string[]).map((id) => {
            const opt = opts.find((o) => o.id === id);
            return opt ? <OptionBadge key={id} name={opt.name} color={opt.color} /> : null;
          })}
        </span>
      );
    }
    case "date":
      return <span>{formatDate(String(value))}</span>;
    case "person":
      return <PersonChip id={String(value)} />;
    case "url":
      return (
        <a
          href={/^https?:\/\//i.test(String(value)) ? String(value) : `https://${String(value)}`}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          className="text-primary truncate underline-offset-2 hover:underline"
        >
          {String(value).replace(/^https?:\/\//i, "")}
        </a>
      );
    case "relation":
      return (
        <span className={cn("flex gap-1", compact ? "flex-wrap" : "overflow-hidden")}>
          {(value as string[]).map((id) =>
            pages[id] ? (
              <Link
                key={id}
                href={`/w/${workspaceId}/pages/${id}`}
                onClick={(e) => e.stopPropagation()}
                className="bg-muted hover:bg-muted/70 inline-flex max-w-40 items-center gap-1 truncate rounded px-1.5 py-0.5 text-xs"
              >
                <PageIcon icon={pages[id]!.icon} className="size-3" />
                <span className="truncate">{pages[id]!.title || "Untitled"}</span>
              </Link>
            ) : null,
          )}
        </span>
      );
    case "ai":
      return (
        <span className={cn("text-sm", compact ? "line-clamp-3" : "line-clamp-2")}>
          <Sparkles className="text-muted-foreground mr-1 inline size-3 align-[-1px]" />
          {String(value)}
        </span>
      );
    default:
      return <span className={cn(compact ? "line-clamp-3" : "truncate")}>{String(value)}</span>;
  }
}

/** The editor that opens for a cell. `onClose` is called when editing ends. */
export function CellEditor({ prop, row, onClose }: { prop: DbProperty; row: DbRow; onClose: () => void }) {
  const { setValue } = useDb();
  const value = row.values[prop.id] as Value;
  const set = (v: unknown) => setValue(row.id, prop.id, v);

  switch (prop.type) {
    case "text":
    case "url":
    case "number":
      return <TextEditor prop={prop} initial={value == null ? "" : String(value)} onSave={(v) => { set(v === "" ? null : v); onClose(); }} />;
    case "select":
    case "multi_select":
      return <OptionsEditor prop={prop} value={value} onChange={set} onClose={onClose} />;
    case "date":
      return (
        <div className="grid gap-2 p-2">
          <Input
            type="date"
            autoFocus
            defaultValue={typeof value === "string" ? value : ""}
            aria-label={prop.name}
            onChange={(e) => e.target.value && set(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && onClose()}
          />
          {value != null && (
            <Button variant="ghost" size="sm" onClick={() => { set(null); onClose(); }}>
              Clear
            </Button>
          )}
        </div>
      );
    case "person":
      return <PersonEditor value={typeof value === "string" ? value : null} onPick={(v) => { set(v); onClose(); }} />;
    case "relation":
      return <RelationEditor prop={prop} value={Array.isArray(value) ? (value as string[]) : []} onChange={set} />;
    case "ai":
      return (
        <div className="grid max-w-sm gap-2 p-3 text-sm">
          <p className="whitespace-pre-wrap">{value ? String(value) : <span className="text-muted-foreground">Not filled yet.</span>}</p>
          <p className="text-muted-foreground text-xs">Filled in by AI from this row. Use the column menu to fill or refresh it.</p>
        </div>
      );
    default:
      return null;
  }
}

function TextEditor({ prop, initial, onSave }: { prop: DbProperty; initial: string; onSave: (v: string | number) => void }) {
  const [text, setText] = useState(initial);
  function save() {
    if (prop.type === "number") {
      if (text.trim() === "") return onSave("");
      const n = Number(text);
      if (Number.isNaN(n)) {
        toast.error("Enter a number.");
        return;
      }
      return onSave(n);
    }
    onSave(text.trim() === "" ? "" : text);
  }
  if (prop.type === "text") {
    return (
      <Textarea
        autoFocus
        value={text}
        aria-label={prop.name}
        onChange={(e) => setText(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            save();
          }
        }}
        className="min-h-20 w-72 resize-none border-0 shadow-none focus-visible:ring-0"
      />
    );
  }
  return (
    <Input
      autoFocus
      value={text}
      inputMode={prop.type === "number" ? "decimal" : "url"}
      aria-label={prop.name}
      placeholder={prop.type === "url" ? "https://…" : "0"}
      onChange={(e) => setText(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => e.key === "Enter" && save()}
      className="w-60 border-0 shadow-none focus-visible:ring-0"
    />
  );
}

function OptionsEditor({ prop, value, onChange, onClose }: { prop: DbProperty; value: Value; onChange: (v: unknown) => void; onClose: () => void }) {
  const { addOption, editable } = useDb();
  const [query, setQuery] = useState("");
  const multi = prop.type === "multi_select";
  const selected = new Set(multi ? ((value as string[] | undefined) ?? []) : value ? [String(value)] : []);
  const options = optionsOf(prop);
  const shown = options.filter((o) => o.name.toLowerCase().includes(query.trim().toLowerCase()));
  const exact = options.some((o) => o.name.toLowerCase() === query.trim().toLowerCase());

  function toggle(id: string) {
    if (multi) {
      const next = new Set(selected);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      onChange([...next]);
    } else {
      onChange(selected.has(id) ? null : id);
      onClose();
    }
  }

  async function create() {
    const name = query.trim();
    if (!name) return;
    try {
      const id = await addOption(prop, name);
      setQuery("");
      toggle(id);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't add the option.");
    }
  }

  return (
    <div className="w-60">
      <div className="border-b p-1.5">
        <Input
          autoFocus
          value={query}
          placeholder={editable ? "Search or add an option" : "Search"}
          aria-label="Search options"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (shown[0] && (exact || !editable)) toggle(shown[0].id);
              else void create();
            }
          }}
          className="h-8 border-0 shadow-none focus-visible:ring-0"
        />
      </div>
      <ul role="listbox" aria-multiselectable={multi} className="max-h-64 overflow-y-auto p-1">
        {shown.map((o) => (
          <li key={o.id}>
            <button
              type="button"
              role="option"
              aria-selected={selected.has(o.id)}
              onClick={() => toggle(o.id)}
              className="hover:bg-muted flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left"
            >
              <OptionBadge name={o.name} color={o.color} />
              {selected.has(o.id) && <Check className="size-3.5" />}
            </button>
          </li>
        ))}
        {query.trim() && !exact && editable && (
          <li>
            <button type="button" onClick={() => void create()} className="hover:bg-muted flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm">
              <Plus className="size-3.5" /> Create <OptionBadge name={query.trim()} />
            </button>
          </li>
        )}
        {shown.length === 0 && !query.trim() && <li className="text-muted-foreground px-2 py-1.5 text-sm">No options yet. Type to add one.</li>}
      </ul>
      {selected.size > 0 && (
        <div className="border-t p-1">
          <button type="button" onClick={() => { onChange(null); onClose(); }} className="text-muted-foreground hover:bg-muted flex w-full items-center gap-2 rounded px-2 py-1.5 text-sm">
            <X className="size-3.5" /> Clear
          </button>
        </div>
      )}
    </div>
  );
}

function PersonEditor({ value, onPick }: { value: string | null; onPick: (v: string | null) => void }) {
  const { people } = useDb();
  const [query, setQuery] = useState("");
  const list = [...people.values()].filter((p) => p.name.toLowerCase().includes(query.toLowerCase()));
  return (
    <div className="w-60">
      <div className="border-b p-1.5">
        <Input autoFocus value={query} placeholder="Search people" aria-label="Search people" onChange={(e) => setQuery(e.target.value)} className="h-8 border-0 shadow-none focus-visible:ring-0" />
      </div>
      <ul className="max-h-64 overflow-y-auto p-1">
        {list.map((p) => (
          <li key={p.id}>
            <button type="button" onClick={() => onPick(p.id === value ? null : p.id)} className="hover:bg-muted flex w-full items-center justify-between rounded px-2 py-1.5">
              <PersonChip id={p.id} />
              {p.id === value && <Check className="size-3.5" />}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function RelationEditor({ prop, value, onChange }: { prop: DbProperty; value: string[]; onChange: (v: unknown) => void }) {
  const { workspaceId } = useDb();
  const target = (prop.config as { database_id?: string }).database_id ?? "";
  const rows = useRows(workspaceId, target, useMemo(() => ({ sorts: [] }), []), Boolean(target));
  const [query, setQuery] = useState("");
  const selected = new Set(value);
  const list = (rows.data?.rows ?? []).filter((r) => (r.title || "Untitled").toLowerCase().includes(query.toLowerCase()));
  return (
    <div className="w-72">
      <div className="border-b p-1.5">
        <Input autoFocus value={query} placeholder="Search rows" aria-label="Search rows" onChange={(e) => setQuery(e.target.value)} className="h-8 border-0 shadow-none focus-visible:ring-0" />
      </div>
      <ul className="max-h-64 overflow-y-auto p-1">
        {rows.isPending && <li className="text-muted-foreground px-2 py-1.5 text-sm">Loading…</li>}
        {list.map((r) => (
          <li key={r.id}>
            <button
              type="button"
              onClick={() => onChange(selected.has(r.id) ? value.filter((v) => v !== r.id) : [...value, r.id])}
              className="hover:bg-muted flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-sm"
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <PageIcon icon={r.icon} className="size-3.5" />
                <span className="truncate">{r.title || "Untitled"}</span>
              </span>
              {selected.has(r.id) && <Check className="size-3.5 shrink-0" />}
            </button>
          </li>
        ))}
        {!rows.isPending && list.length === 0 && <li className="text-muted-foreground px-2 py-1.5 text-sm">No rows found.</li>}
      </ul>
    </div>
  );
}

/** A cell you can click to edit: the value, and its editor in a popover. Checkboxes toggle in place. */
export function EditableCell({ prop, row, className, compact }: { prop: DbProperty; row: DbRow; className?: string; compact?: boolean }) {
  const { editable, setValue } = useDb();
  const [open, setOpen] = useState(false);

  if (prop.type === "checkbox") {
    return (
      <div className={cn("flex items-center", className)}>
        <Checkbox
          checked={row.values[prop.id] === true}
          disabled={!editable}
          aria-label={`${prop.name}: ${row.title || "Untitled"}`}
          onCheckedChange={(c) => setValue(row.id, prop.id, c === true)}
          onClick={(e) => e.stopPropagation()}
        />
      </div>
    );
  }
  if (!editable && prop.type !== "ai") {
    return (
      <div className={cn("flex min-w-0 items-center", className)}>
        <CellDisplay prop={prop} row={row} compact={compact} />
      </div>
    );
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          onClick={(e) => e.stopPropagation()}
          aria-label={`Edit ${prop.name} of ${row.title || "Untitled"}`}
          className={cn("hover:bg-muted/60 focus-visible:ring-ring/50 flex min-w-0 items-center text-left outline-none focus-visible:ring-2", className)}
        >
          <CellDisplay prop={prop} row={row} compact={compact} />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" sideOffset={2} className="w-auto p-0" onClick={(e) => e.stopPropagation()}>
        <CellEditor prop={prop} row={row} onClose={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  );
}

export function OpenRowLink({ href, label }: { href: string; label: string }) {
  return (
    <Button asChild variant="outline" size="xs" className="bg-background h-6 gap-1 px-1.5 text-xs">
      <Link href={href} aria-label={label} onClick={(e) => e.stopPropagation()}>
        <ExternalLink className="size-3" /> Open
      </Link>
    </Button>
  );
}
