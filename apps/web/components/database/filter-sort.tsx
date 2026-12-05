"use client";

import { ArrowUpDown, Eye, EyeOff, ListFilter, Plus, X } from "lucide-react";
import { useState } from "react";

import { useDb } from "@/components/database/context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { optionsOf, type Condition, type DbProperty, type FilterGroup, type Sort, type ViewConfig } from "@/hooks/use-databases";
import { DATE_RANGES, needsValue, OPERATORS, typeIcon } from "@/lib/db-format";
import { cn } from "@/lib/utils";

const TITLE = "title";

function isCondition(c: Condition | FilterGroup): c is Condition {
  return "op" in c;
}

/** Filterable "properties": the title plus every property except relations. */
function useFilterable(): { id: string; name: string; type: string; prop?: DbProperty }[] {
  const { db } = useDb();
  return [
    { id: TITLE, name: "Name", type: "title" },
    ...db.properties.filter((p) => p.type !== "relation").map((p) => ({ id: p.id, name: p.name, type: p.type, prop: p })),
  ];
}

function ValueInput({ condition, onChange }: { condition: Condition; onChange: (value: Condition["value"]) => void }) {
  const { db, people } = useDb();
  const prop = db.properties.find((p) => p.id === condition.property);
  const type = condition.property === TITLE ? "title" : (prop?.type ?? "text");
  const value = condition.value;
  const [text, setText] = useState(value == null ? "" : String(value));

  if (!needsValue(condition.op)) return null;
  if (type === "select" || type === "multi_select") {
    return (
      <Select value={typeof value === "string" ? value : ""} onValueChange={onChange}>
        <SelectTrigger className="h-8 min-w-0 flex-1" aria-label="Value">
          <SelectValue placeholder="Choose…" />
        </SelectTrigger>
        <SelectContent>
          {optionsOf(prop!).map((o) => (
            <SelectItem key={o.id} value={o.id}>
              {o.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  }
  if (type === "person") {
    return (
      <Select value={typeof value === "string" ? value : ""} onValueChange={onChange}>
        <SelectTrigger className="h-8 min-w-0 flex-1" aria-label="Value">
          <SelectValue placeholder="Choose…" />
        </SelectTrigger>
        <SelectContent>
          {[...people.values()].map((p) => (
            <SelectItem key={p.id} value={p.id}>
              {p.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  }
  if (type === "date" && condition.op === "within") {
    return (
      <Select value={typeof value === "string" ? value : ""} onValueChange={onChange}>
        <SelectTrigger className="h-8 min-w-0 flex-1" aria-label="Value">
          <SelectValue placeholder="Choose…" />
        </SelectTrigger>
        <SelectContent>
          {DATE_RANGES.map((r) => (
            <SelectItem key={r.value} value={r.value}>
              {r.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  }
  if (type === "date") {
    const relative = value === "today" || value === "tomorrow" || value === "yesterday";
    return (
      <div className="flex min-w-0 flex-1 gap-1">
        <Select value={relative ? String(value) : "exact"} onValueChange={(v) => onChange(v === "exact" ? null : v)}>
          <SelectTrigger className="h-8 w-28" aria-label="Day">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="today">Today</SelectItem>
            <SelectItem value="tomorrow">Tomorrow</SelectItem>
            <SelectItem value="yesterday">Yesterday</SelectItem>
            <SelectItem value="exact">Exact date</SelectItem>
          </SelectContent>
        </Select>
        {!relative && (
          <Input type="date" className="h-8 min-w-0 flex-1" aria-label="Date" value={typeof value === "string" ? value : ""} onChange={(e) => onChange(e.target.value || null)} />
        )}
      </div>
    );
  }
  return (
    <Input
      className="h-8 min-w-0 flex-1"
      aria-label="Value"
      inputMode={type === "number" ? "decimal" : undefined}
      value={text}
      placeholder="Value"
      onChange={(e) => setText(e.target.value)}
      onBlur={() => onChange(type === "number" ? (text === "" ? null : Number(text)) : text)}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
    />
  );
}

function complete(c: Condition): boolean {
  return !needsValue(c.op) || (c.value !== null && c.value !== undefined && c.value !== "");
}

export function FilterButton({ config, onConfig }: { config: ViewConfig; onConfig: (c: ViewConfig) => void }) {
  const { editable } = useDb();
  const filterable = useFilterable();
  const group: FilterGroup = config.filter ?? { mode: "and", conditions: [] };
  const [draft, setDraft] = useState<(Condition | FilterGroup)[]>(group.conditions ?? []);
  const [mode, setMode] = useState<"and" | "or">(group.mode ?? "and");
  const active = (group.conditions ?? []).length;

  function commit(next: (Condition | FilterGroup)[], nextMode = mode) {
    setDraft(next);
    const ready = next.filter((c) => !isCondition(c) || complete(c));
    onConfig({ ...config, filter: ready.length ? { mode: nextMode, conditions: ready } : null });
  }

  function update(i: number, patch: Partial<Condition>) {
    commit(
      draft.map((c, j) => {
        if (j !== i || !isCondition(c)) return c;
        const next = { ...c, ...patch };
        if (patch.property && patch.property !== c.property) {
          const type = filterable.find((f) => f.id === patch.property)?.type ?? "text";
          next.op = (OPERATORS[type] ?? OPERATORS.text!)[0]!.op as Condition["op"];
          next.value = null;
        }
        if (patch.op && !needsValue(patch.op)) next.value = null;
        return next;
      }),
    );
  }

  return (
    <Popover onOpenChange={(open) => open && (setDraft(group.conditions ?? []), setMode(group.mode ?? "and"))}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" className={cn("h-7 gap-1.5", active > 0 && "text-primary")}>
          <ListFilter className="size-3.5" /> Filter{active > 0 ? ` · ${active}` : ""}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="grid w-[30rem] max-w-[calc(100vw-2rem)] gap-2">
        {draft.length === 0 && <p className="text-muted-foreground text-sm">No filters. Rows that match every filter are shown.</p>}
        {draft.map((c, i) => {
          if (!isCondition(c)) {
            return (
              <div key={i} className="text-muted-foreground flex items-center justify-between rounded border px-2 py-1.5 text-xs">
                A group of {c.conditions?.length ?? 0} conditions
                {editable && (
                  <button type="button" aria-label="Remove group" onClick={() => commit(draft.filter((_, j) => j !== i))}>
                    <X className="size-3.5" />
                  </button>
                )}
              </div>
            );
          }
          const type = filterable.find((f) => f.id === c.property)?.type ?? "text";
          return (
            <div key={i} className="flex items-center gap-1.5">
              <span className="text-muted-foreground w-12 shrink-0 text-xs">
                {i === 0 ? (
                  "Where"
                ) : i === 1 && editable ? (
                  <button type="button" className="hover:text-foreground underline-offset-2 hover:underline" onClick={() => { const m = mode === "and" ? "or" : "and"; setMode(m); commit(draft, m); }}>
                    {mode}
                  </button>
                ) : (
                  mode
                )}
              </span>
              <Select value={c.property} onValueChange={(v) => update(i, { property: v })} disabled={!editable}>
                <SelectTrigger className="h-8 w-32" aria-label="Property">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {filterable.map((f) => {
                    const Icon = f.id === TITLE ? typeIcon("text") : typeIcon(f.type);
                    return (
                      <SelectItem key={f.id} value={f.id}>
                        <Icon className="size-3.5" /> {f.name}
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
              <Select value={c.op} onValueChange={(v) => update(i, { op: v as Condition["op"] })} disabled={!editable}>
                <SelectTrigger className="h-8 w-32" aria-label="Operator">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(OPERATORS[type] ?? OPERATORS.text!).map((o) => (
                    <SelectItem key={o.op} value={o.op}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <ValueInput key={`${i}-${c.property}-${c.op}`} condition={c} onChange={(value) => update(i, { value })} />
              {editable && (
                <button type="button" aria-label="Remove filter" className="text-muted-foreground hover:text-foreground" onClick={() => commit(draft.filter((_, j) => j !== i))}>
                  <X className="size-3.5" />
                </button>
              )}
            </div>
          );
        })}
        {editable && (
          <div className="flex justify-between">
            <Button
              variant="ghost"
              size="sm"
              className="h-7"
              onClick={() => setDraft([...draft, { property: TITLE, op: "contains", value: null }])}
            >
              <Plus className="size-3.5" /> Add a filter
            </Button>
            {draft.length > 0 && (
              <Button variant="ghost" size="sm" className="h-7" onClick={() => commit([])}>
                Clear all
              </Button>
            )}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

export function SortButton({ config, onConfig }: { config: ViewConfig; onConfig: (c: ViewConfig) => void }) {
  const { editable } = useDb();
  const filterable = useFilterable();
  const sorts = config.sorts;
  const set = (next: Sort[]) => onConfig({ ...config, sorts: next });
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" className={cn("h-7 gap-1.5", sorts.length > 0 && "text-primary")}>
          <ArrowUpDown className="size-3.5" /> Sort{sorts.length > 0 ? ` · ${sorts.length}` : ""}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="grid w-96 gap-2">
        {sorts.length === 0 && <p className="text-muted-foreground text-sm">Rows are in the order they were added.</p>}
        {sorts.map((s, i) => (
          <div key={i} className="flex items-center gap-1.5">
            <Select value={s.property} disabled={!editable} onValueChange={(v) => set(sorts.map((x, j) => (j === i ? { ...x, property: v } : x)))}>
              <SelectTrigger className="h-8 flex-1" aria-label="Sort by">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {filterable.map((f) => (
                  <SelectItem key={f.id} value={f.id}>
                    {f.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={s.direction ?? "asc"} disabled={!editable} onValueChange={(v) => set(sorts.map((x, j) => (j === i ? { ...x, direction: v as "asc" | "desc" } : x)))}>
              <SelectTrigger className="h-8 w-32" aria-label="Direction">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="asc">Ascending</SelectItem>
                <SelectItem value="desc">Descending</SelectItem>
              </SelectContent>
            </Select>
            {editable && (
              <button type="button" aria-label="Remove sort" className="text-muted-foreground hover:text-foreground" onClick={() => set(sorts.filter((_, j) => j !== i))}>
                <X className="size-3.5" />
              </button>
            )}
          </div>
        ))}
        {editable && sorts.length < 5 && (
          <Button
            variant="ghost"
            size="sm"
            className="h-7 justify-self-start"
            onClick={() => set([...sorts, { property: filterable.find((f) => !sorts.some((s) => s.property === f.id))?.id ?? TITLE, direction: "asc" }])}
          >
            <Plus className="size-3.5" /> Add a sort
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}

export function PropertiesButton({ config, onConfig }: { config: ViewConfig; onConfig: (c: ViewConfig) => void }) {
  const { db, editable } = useDb();
  const hidden = new Set(config.hidden);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" className="h-7 gap-1.5" aria-label="Show or hide properties">
          <Eye className="size-3.5" /> <span className="hidden md:inline">Properties</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="grid w-60 gap-0.5 p-1.5">
        {db.properties.length === 0 && <p className="text-muted-foreground p-2 text-sm">No properties yet.</p>}
        {db.properties.map((p) => {
          const Icon = typeIcon(p.type);
          const isHidden = hidden.has(p.id);
          return (
            <button
              key={p.id}
              type="button"
              disabled={!editable}
              aria-pressed={!isHidden}
              onClick={() => onConfig({ ...config, hidden: isHidden ? config.hidden.filter((h) => h !== p.id) : [...config.hidden, p.id] })}
              className="hover:bg-muted flex items-center gap-2 rounded px-2 py-1.5 text-left text-sm disabled:opacity-60"
            >
              <Icon className="text-muted-foreground size-3.5" />
              <span className={cn("flex-1 truncate", isHidden && "text-muted-foreground")}>{p.name}</span>
              {isHidden ? <EyeOff className="text-muted-foreground size-3.5" /> : <Eye className="size-3.5" />}
            </button>
          );
        })}
      </PopoverContent>
    </Popover>
  );
}
