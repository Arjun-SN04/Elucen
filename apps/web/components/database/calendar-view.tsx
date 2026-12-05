"use client";

import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { useDb } from "@/components/database/context";
import { PageIcon } from "@/components/pages/page-icon";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { DbRow, DbView, ViewConfig } from "@/hooks/use-databases";
import { localISODate } from "@/lib/db-format";
import { cn } from "@/lib/utils";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MAX_PER_DAY = 4;

/** The 6×7 days shown for a month, Monday first. */
export function monthGrid(year: number, month: number): Date[] {
  const first = new Date(year, month, 1);
  const offset = (first.getDay() + 6) % 7; // days since Monday
  return Array.from({ length: 42 }, (_, i) => new Date(year, month, 1 - offset + i));
}

export function CalendarView({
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
  const { db, editable, mutations, setValue, workspaceId } = useDb();
  const today = new Date();
  const [month, setMonth] = useState({ year: today.getFullYear(), month: today.getMonth() });
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const dateProps = db.properties.filter((p) => p.type === "date");
  const dateProp = db.properties.find((p) => p.id === view.config.date_property);
  const days = useMemo(() => monthGrid(month.year, month.month), [month]);

  const byDay = useMemo(() => {
    const map = new Map<string, DbRow[]>();
    if (!dateProp) return map;
    for (const row of rows) {
      const d = row.values[dateProp.id];
      if (typeof d !== "string") continue;
      map.set(d, [...(map.get(d) ?? []), row]);
    }
    return map;
  }, [rows, dateProp]);

  if (!dateProp) {
    return (
      <div className="text-muted-foreground grid max-w-sm gap-2 rounded-lg border border-dashed p-6 text-sm">
        <p>A calendar places rows on the day in a date property.</p>
        {dateProps.length > 0 && editable ? (
          <Select onValueChange={(id) => onConfig({ ...view.config, date_property: id })}>
            <SelectTrigger className="h-8 w-56" aria-label="Date property">
              <SelectValue placeholder="Show by…" />
            </SelectTrigger>
            <SelectContent>
              {dateProps.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <p>Add a date property first.</p>
        )}
      </div>
    );
  }

  const undated = rows.filter((r) => typeof r.values[dateProp.id] !== "string").length;
  const title = new Date(month.year, month.month, 1).toLocaleDateString(undefined, { month: "long", year: "numeric" });
  const step = (delta: number) =>
    setMonth(({ year, month: m }) => {
      const d = new Date(year, m + delta, 1);
      return { year: d.getFullYear(), month: d.getMonth() };
    });

  return (
    <div className="pb-4">
      <div className="mb-2 flex items-center gap-2">
        <h3 className="text-sm font-semibold" aria-live="polite">
          {title}
        </h3>
        <span className="text-muted-foreground text-xs">by {dateProp.name}</span>
        {undated > 0 && <span className="text-muted-foreground text-xs">· {undated} without a date</span>}
        <div className="ml-auto flex items-center gap-1">
          <Button variant="ghost" size="icon-sm" aria-label="Previous month" onClick={() => step(-1)}>
            <ChevronLeft className="size-4" />
          </Button>
          <Button variant="outline" size="sm" className="h-7" onClick={() => setMonth({ year: today.getFullYear(), month: today.getMonth() })}>
            Today
          </Button>
          <Button variant="ghost" size="icon-sm" aria-label="Next month" onClick={() => step(1)}>
            <ChevronRight className="size-4" />
          </Button>
        </div>
      </div>
      <div className="grid grid-cols-7 overflow-hidden rounded-lg border text-sm" role="grid" aria-label={`${view.name}, ${title}`}>
        {WEEKDAYS.map((d) => (
          <div key={d} role="columnheader" className="text-muted-foreground bg-muted/30 border-b px-2 py-1 text-xs font-medium">
            {d}
          </div>
        ))}
        {days.map((day) => {
          const iso = localISODate(day);
          const items = byDay.get(iso) ?? [];
          const inMonth = day.getMonth() === month.month;
          const isToday = iso === localISODate(today);
          const shown = expanded === iso ? items : items.slice(0, MAX_PER_DAY);
          return (
            <div
              key={iso}
              role="gridcell"
              aria-label={`${day.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}, ${items.length} ${items.length === 1 ? "row" : "rows"}`}
              onDragOver={(e) => {
                if (!dragging) return;
                e.preventDefault();
                setOver(iso);
              }}
              onDragLeave={() => setOver((o) => (o === iso ? null : o))}
              onDrop={(e) => {
                e.preventDefault();
                setOver(null);
                if (dragging) setValue(dragging, dateProp.id, iso);
                setDragging(null);
              }}
              className={cn(
                "group/day relative min-h-28 border-b border-l p-1 [&:nth-child(7n+1)]:border-l-0",
                !inMonth && "bg-muted/20 text-muted-foreground",
                over === iso && "bg-primary/5 ring-ring ring-1 ring-inset",
              )}
            >
              <div className="mb-1 flex items-center justify-between">
                <span className={cn("grid size-6 place-items-center rounded-full text-xs tabular-nums", isToday && "bg-primary text-primary-foreground font-semibold")}>
                  {day.getDate()}
                </span>
                {editable && (
                  <button
                    type="button"
                    aria-label={`New row on ${iso}`}
                    onClick={() =>
                      mutations.addRow.mutate({ title: "", values: { ...newRowValues, [dateProp.id]: iso } }, { onError: (e) => toast.error(e.message) })
                    }
                    className="text-muted-foreground hover:bg-muted grid size-6 place-items-center rounded opacity-0 group-hover/day:opacity-100 focus-visible:opacity-100"
                  >
                    <Plus className="size-3.5" />
                  </button>
                )}
              </div>
              <ul className="grid gap-0.5">
                {shown.map((row) => (
                  <li
                    key={row.id}
                    draggable={editable}
                    onDragStart={(e) => {
                      setDragging(row.id);
                      e.dataTransfer.effectAllowed = "move";
                    }}
                    onDragEnd={() => setDragging(null)}
                  >
                    <Link
                      href={`/w/${workspaceId}/pages/${row.id}`}
                      className={cn("bg-background hover:bg-muted flex items-center gap-1 truncate rounded border px-1.5 py-0.5 text-xs shadow-xs", dragging === row.id && "opacity-40")}
                    >
                      <PageIcon icon={row.icon} className="text-muted-foreground size-3 shrink-0" />
                      <span className="truncate">{row.title || "Untitled"}</span>
                    </Link>
                  </li>
                ))}
              </ul>
              {items.length > MAX_PER_DAY && expanded !== iso && (
                <button type="button" onClick={() => setExpanded(iso)} className="text-muted-foreground hover:text-foreground mt-0.5 px-1 text-xs">
                  {items.length - MAX_PER_DAY} more
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
