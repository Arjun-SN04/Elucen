"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";

import { CellDisplay, EditableCell, OptionBadge } from "@/components/database/cells";
import { useDb } from "@/components/database/context";
import { visibleProperties } from "@/components/database/table-view";
import { PageIcon } from "@/components/pages/page-icon";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { optionsOf, type DbProperty, type DbRow, type DbView, type ViewConfig } from "@/hooks/use-databases";
import { cn } from "@/lib/utils";

interface Column {
  key: string;
  value: unknown;
  label: React.ReactNode;
}

function columnsFor(prop: DbProperty, people: Map<string, { name: string }>): Column[] {
  if (prop.type === "select") {
    return [
      ...optionsOf(prop).map((o) => ({ key: o.id, value: o.id, label: <OptionBadge name={o.name} color={o.color} /> })),
      { key: "", value: null, label: <span className="text-muted-foreground text-xs">No {prop.name}</span> },
    ];
  }
  if (prop.type === "checkbox") {
    return [
      { key: "true", value: true, label: <span className="text-xs font-medium">{prop.name}</span> },
      { key: "false", value: false, label: <span className="text-muted-foreground text-xs">Not {prop.name.toLowerCase()}</span> },
    ];
  }
  // person
  return [
    ...[...people.entries()].map(([id, p]) => ({ key: id, value: id, label: <span className="text-xs font-medium">{p.name}</span> })),
    { key: "", value: null, label: <span className="text-muted-foreground text-xs">No {prop.name}</span> },
  ];
}

function keyOf(prop: DbProperty, row: DbRow): string {
  const v = row.values[prop.id];
  if (prop.type === "checkbox") return v === true ? "true" : "false";
  return typeof v === "string" ? v : "";
}

export function BoardView({
  view,
  rows,
  onConfig,
  newRowValues,
}: {
  view: DbView;
  rows: DbRow[];
  onConfig: (config: ViewConfig) => void;
  newRowValues: Record<string, unknown>;
}) {
  const { db, editable, mutations, people, setValue, workspaceId } = useDb();
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const groupable = db.properties.filter((p) => ["select", "person", "checkbox"].includes(p.type));
  const group = db.properties.find((p) => p.id === view.config.group_by);

  if (!group) {
    return (
      <div className="text-muted-foreground grid max-w-sm gap-2 rounded-lg border border-dashed p-6 text-sm">
        <p>A board groups rows into columns. Choose a select, person or checkbox property to group by.</p>
        {groupable.length > 0 && editable ? (
          <Select onValueChange={(id) => onConfig({ ...view.config, group_by: id })}>
            <SelectTrigger className="h-8 w-56" aria-label="Group by">
              <SelectValue placeholder="Group by…" />
            </SelectTrigger>
            <SelectContent>
              {groupable.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <p>Add a select property (like Status) first.</p>
        )}
      </div>
    );
  }

  const columns = columnsFor(group, people);
  const shown = visibleProperties(db, view.config).filter((p) => p.id !== group.id);
  const byColumn = new Map<string, DbRow[]>(columns.map((c) => [c.key, []]));
  for (const row of rows) {
    const k = keyOf(group, row);
    (byColumn.get(k) ?? byColumn.get("")!)?.push(row);
  }

  function drop(column: Column) {
    setOver(null);
    const row = rows.find((r) => r.id === dragging);
    setDragging(null);
    if (!row || keyOf(group!, row) === column.key) return;
    setValue(row.id, group!.id, column.value);
  }

  return (
    <div className="flex gap-3 overflow-x-auto pb-4" role="list" aria-label={`${view.name}, grouped by ${group.name}`}>
      {columns.map((column) => {
        const items = byColumn.get(column.key) ?? [];
        return (
          <section
            key={column.key || "none"}
            role="listitem"
            aria-label={typeof column.key === "string" ? `${column.key ? "" : "No value "}column with ${items.length} rows` : undefined}
            onDragOver={(e) => {
              if (!dragging) return;
              e.preventDefault();
              setOver(column.key);
            }}
            onDragLeave={() => setOver((o) => (o === column.key ? null : o))}
            onDrop={(e) => {
              e.preventDefault();
              drop(column);
            }}
            className={cn("bg-muted/30 flex w-72 shrink-0 flex-col rounded-lg p-2", over === column.key && "ring-ring ring-2")}
          >
            <header className="mb-2 flex items-center gap-2 px-1">
              {column.label}
              <span className="text-muted-foreground text-xs tabular-nums">{items.length}</span>
            </header>
            <ul className="grid gap-2">
              {items.map((row) => (
                <li
                  key={row.id}
                  draggable={editable}
                  onDragStart={(e) => {
                    setDragging(row.id);
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", row.id);
                  }}
                  onDragEnd={() => {
                    setDragging(null);
                    setOver(null);
                  }}
                  className={cn("bg-background rounded-md border p-2.5 shadow-xs transition-opacity", dragging === row.id && "opacity-40")}
                >
                  <Link href={`/w/${workspaceId}/pages/${row.id}`} className="flex items-center gap-1.5 text-sm font-medium hover:underline">
                    <PageIcon icon={row.icon} className="text-muted-foreground size-3.5" />
                    <span className="truncate">{row.title || "Untitled"}</span>
                  </Link>
                  <div className="mt-1.5 grid gap-1">
                    {shown.map((p) =>
                      p.type === "checkbox" ? null : row.values[p.id] === undefined && p.type !== "ai" ? null : (
                        <div key={p.id} className="flex min-w-0 text-xs">
                          {editable ? (
                            <EditableCell prop={p} row={row} compact className="w-full rounded px-1 py-0.5" />
                          ) : (
                            <CellDisplay prop={p} row={row} compact />
                          )}
                        </div>
                      ),
                    )}
                  </div>
                </li>
              ))}
            </ul>
            {editable && (
              <button
                type="button"
                onClick={() =>
                  mutations.addRow.mutate(
                    { title: "", values: { ...newRowValues, ...(column.value === null || column.value === false ? {} : { [group.id]: column.value }) } },
                    { onError: (e) => toast.error(e.message) },
                  )
                }
                className="text-muted-foreground hover:bg-muted mt-2 flex items-center gap-1.5 rounded px-1.5 py-1 text-sm"
              >
                <Plus className="size-3.5" /> New
              </button>
            )}
          </section>
        );
      })}
    </div>
  );
}
