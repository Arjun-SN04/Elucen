"use client";

import { Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { EditableCell, OpenRowLink } from "@/components/database/cells";
import { useDb } from "@/components/database/context";
import { AddPropertyButton, PropertyHeader } from "@/components/database/property-menu";
import { PageIcon } from "@/components/pages/page-icon";
import type { DbProperty, DbRow, DbView, ViewConfig } from "@/hooks/use-databases";
import { cn } from "@/lib/utils";

const TITLE = "title";
const DEFAULT_WIDTH: Record<string, number> = { title: 280, text: 220, ai: 300, url: 200, relation: 220, multi_select: 220, checkbox: 90, number: 120, date: 150 };

export function visibleProperties(db: { properties: DbProperty[] }, config: ViewConfig): DbProperty[] {
  const hidden = new Set(config.hidden);
  const order = config.order.filter((id) => id !== TITLE);
  const byId = new Map(db.properties.map((p) => [p.id, p]));
  const ordered = [...order.map((id) => byId.get(id)).filter((p): p is DbProperty => Boolean(p)), ...db.properties.filter((p) => !order.includes(p.id))];
  return ordered.filter((p) => !hidden.has(p.id));
}

/** The row title, edited in place. */
export function TitleCell({ row, autoFocus, onDone }: { row: DbRow; autoFocus?: boolean; onDone?: () => void }) {
  const { editable, setTitle, workspaceId } = useDb();
  const [value, setValue] = useState(row.title);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => setValue(row.title), [row.title]);
  useEffect(() => {
    if (autoFocus) input.current?.focus();
  }, [autoFocus]);
  const commit = () => {
    if (value !== row.title) setTitle(row.id, value);
    onDone?.();
  };
  return (
    <div className="group/title flex min-w-0 items-center gap-1.5 px-2">
      <PageIcon icon={row.icon} className="text-muted-foreground size-3.5 shrink-0" />
      {editable ? (
        <input
          ref={input}
          value={value}
          placeholder="Untitled"
          aria-label="Row title"
          onChange={(e) => setValue(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") input.current?.blur();
            if (e.key === "Escape") {
              setValue(row.title);
              input.current?.blur();
            }
          }}
          className="placeholder:text-muted-foreground/60 min-w-0 flex-1 truncate bg-transparent py-1.5 font-medium outline-none"
        />
      ) : (
        <span className="min-w-0 flex-1 truncate py-1.5 font-medium">{row.title || "Untitled"}</span>
      )}
      <span className="opacity-0 transition-opacity group-hover/title:opacity-100 focus-within:opacity-100">
        <OpenRowLink href={`/w/${workspaceId}/pages/${row.id}`} label={`Open ${row.title || "Untitled"}`} />
      </span>
    </div>
  );
}

export function TableView({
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
  const { db, editable, mutations } = useDb();
  const config = view.config;
  const props = visibleProperties(db, config);
  const [widths, setWidths] = useState<Record<string, number>>(config.widths);
  const [focusRow, setFocusRow] = useState<string | null>(null);
  useEffect(() => setWidths(view.config.widths), [view.config.widths]);

  const widthOf = (id: string, type: string) => widths[id] ?? DEFAULT_WIDTH[id === TITLE ? TITLE : type] ?? 180;
  const sortOf = (id: string) => config.sorts.find((s) => s.property === id)?.direction;

  function setSort(id: string, direction: "asc" | "desc" | null) {
    const rest = config.sorts.filter((s) => s.property !== id);
    onConfig({ ...config, sorts: direction ? [{ property: id, direction }, ...rest].slice(0, 5) : rest });
  }

  function startResize(e: React.PointerEvent, id: string, type: string) {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const start = widthOf(id, type);
    let latest = start;
    const move = (ev: PointerEvent) => {
      latest = Math.max(60, Math.min(1200, start + ev.clientX - startX));
      setWidths((w) => ({ ...w, [id]: latest }));
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      if (latest !== start && editable) onConfig({ ...config, widths: { ...config.widths, [id]: Math.round(latest) } });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  function addRow() {
    mutations.addRow.mutate(
      { title: "", values: newRowValues },
      { onSuccess: (row) => setFocusRow(row.id), onError: (e) => toast.error(e.message) },
    );
  }

  const columns = [{ id: TITLE, type: TITLE }, ...props.map((p) => ({ id: p.id, type: p.type }))];
  const template = `${columns.map((c) => `${widthOf(c.id, c.type)}px`).join(" ")} ${editable ? "40px" : ""} minmax(40px,1fr)`;

  function Resizer({ id, type }: { id: string; type: string }) {
    return (
      <span
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize column"
        onPointerDown={(e) => startResize(e, id, type)}
        className="hover:bg-ring/60 absolute top-0 right-0 z-[1] h-full w-1.5 cursor-col-resize"
      />
    );
  }

  return (
    <div className="overflow-x-auto pb-2" role="table" aria-label={`${db.page.title || "Untitled"}: ${view.name}`} aria-rowcount={rows.length + 1}>
      <div className="min-w-max text-sm">
        {/* Header */}
        <div role="row" className="text-muted-foreground grid border-y" style={{ gridTemplateColumns: template }}>
          <div role="columnheader" className="group/th relative flex h-8 items-center border-r">
            <button
              type="button"
              onClick={() => setSort(TITLE, sortOf(TITLE) === "asc" ? "desc" : sortOf(TITLE) === "desc" ? null : "asc")}
              className="hover:bg-muted flex h-full w-full items-center gap-1.5 px-2 text-left text-xs font-medium"
              aria-label={`Title, ${sortOf(TITLE) ? `sorted ${sortOf(TITLE)}ending` : "click to sort"}`}
            >
              Name {sortOf(TITLE) === "asc" ? "↑" : sortOf(TITLE) === "desc" ? "↓" : ""}
            </button>
            <Resizer id={TITLE} type={TITLE} />
          </div>
          {props.map((p) => (
            <div key={p.id} role="columnheader" className="group/th relative flex h-8 items-center border-r">
              <PropertyHeader
                prop={p}
                sort={sortOf(p.id)}
                onSort={(d) => setSort(p.id, d)}
                onHide={editable ? () => onConfig({ ...config, hidden: [...config.hidden, p.id] }) : undefined}
                className="h-full w-full px-2"
              />
              <Resizer id={p.id} type={p.type} />
            </div>
          ))}
          {editable && (
            <div role="columnheader" className="flex h-8 items-center border-r">
              <AddPropertyButton className="h-full w-full" afterId={props.at(-1)?.id} />
            </div>
          )}
          <div role="columnheader" aria-hidden />
        </div>

        {/* Rows */}
        {rows.map((row) => (
          <div key={row.id} role="row" className="group/row hover:bg-muted/30 grid border-b" style={{ gridTemplateColumns: template }}>
            <div role="cell" className="flex min-h-9 items-center border-r">
              <TitleCell row={row} autoFocus={focusRow === row.id} onDone={() => setFocusRow(null)} />
            </div>
            {props.map((p) => (
              <div key={p.id} role="cell" className="flex min-h-9 min-w-0 items-stretch border-r">
                <EditableCell prop={p} row={row} className={cn("w-full px-2 py-1.5", p.type === "checkbox" && "justify-center")} />
              </div>
            ))}
            {editable && (
              <div role="cell" className="flex items-center justify-center border-r">
                <button
                  type="button"
                  aria-label={`Delete ${row.title || "Untitled"}`}
                  onClick={() =>
                    mutations.deleteRow.mutate(row.id, {
                      onSuccess: () => toast.success("Row moved to trash"),
                      onError: (e) => toast.error(e.message),
                    })
                  }
                  className="text-muted-foreground hover:text-destructive opacity-0 transition-opacity group-hover/row:opacity-100 focus-visible:opacity-100"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>
            )}
            <div role="cell" aria-hidden />
          </div>
        ))}

        {editable && (
          <button
            type="button"
            onClick={addRow}
            disabled={mutations.addRow.isPending}
            className="text-muted-foreground hover:bg-muted/40 flex h-9 w-full items-center gap-1.5 border-b px-2 text-left text-sm"
          >
            <Plus className="size-3.5" /> New
          </button>
        )}
        {!editable && rows.length === 0 && <p className="text-muted-foreground px-2 py-6 text-sm">No rows.</p>}
      </div>
    </div>
  );
}
