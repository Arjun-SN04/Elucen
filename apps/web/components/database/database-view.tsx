"use client";

import { CalendarDays, Columns3, Loader2, MoreHorizontal, Plus, Sparkles, Table2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { BoardView } from "@/components/database/board-view";
import { CalendarView } from "@/components/database/calendar-view";
import { DatabaseProvider, useDb } from "@/components/database/context";
import { FilterButton, PropertiesButton, SortButton } from "@/components/database/filter-sort";
import { TableView } from "@/components/database/table-view";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  useAskDatabase,
  useDatabase,
  useRows,
  type Condition,
  type DbView,
  type FilterGroup,
  type ViewConfig,
  type ViewQuery,
} from "@/hooks/use-databases";
import { cn } from "@/lib/utils";

const VIEW_TYPES = [
  { type: "table", label: "Table", icon: Table2 },
  { type: "board", label: "Board", icon: Columns3 },
  { type: "calendar", label: "Calendar", icon: CalendarDays },
] as const;

function viewIcon(type: string) {
  return VIEW_TYPES.find((v) => v.type === type)?.icon ?? Table2;
}

interface Ask {
  question: string;
  explanation: string;
  query: ViewQuery;
}

/** Values a new row needs to show up in the current filter (simple "is" conditions). */
function valuesFromFilter(filter: FilterGroup | null | undefined): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!filter || filter.mode === "or") return out;
  for (const c of filter.conditions ?? []) {
    if (!("op" in c)) continue;
    const cond = c as Condition;
    if (cond.property === "title") continue;
    if (cond.op === "equals" && typeof cond.value === "string" && !["today", "tomorrow", "yesterday"].includes(cond.value)) out[cond.property] = cond.value;
    if (cond.op === "contains" && typeof cond.value === "string") out[cond.property] = [cond.value];
    if (cond.op === "is_checked") out[cond.property] = true;
  }
  return out;
}

export function DatabaseView({ workspaceId, databaseId, editable }: { workspaceId: string; databaseId: string; editable: boolean }) {
  const db = useDatabase(workspaceId, databaseId);
  if (db.isPending) {
    return (
      <div className="grid gap-2">
        <Skeleton className="h-8 w-80" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  if (!db.data) return <p className="text-muted-foreground text-sm">Couldn&apos;t load this database.</p>;
  return (
    <DatabaseProvider workspaceId={workspaceId} db={db.data} editable={editable} pages={{}}>
      <DatabaseBody />
    </DatabaseProvider>
  );
}

function DatabaseBody() {
  const { workspaceId, db, editable, mutations } = useDb();
  const storageKey = `elucen:db-view:${db.page.id}`;
  const [viewId, setViewId] = useState<string | null>(null);
  useEffect(() => {
    const saved = typeof window !== "undefined" ? window.sessionStorage.getItem(storageKey) : null;
    setViewId(saved && db.views.some((v) => v.id === saved) ? saved : (db.views[0]?.id ?? null));
    // Only when the database changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db.page.id]);
  const view = db.views.find((v) => v.id === viewId) ?? db.views[0]!;
  const [ask, setAsk] = useState<Ask | null>(null);

  const query: ViewQuery = useMemo(
    () => (ask ? { filter: ask.query.filter, sorts: ask.query.sorts?.length ? ask.query.sorts : view.config.sorts } : { filter: view.config.filter, sorts: view.config.sorts }),
    [ask, view.config.filter, view.config.sorts],
  );
  const rows = useRows(workspaceId, db.page.id, query);

  function pick(id: string) {
    setViewId(id);
    setAsk(null);
    window.sessionStorage.setItem(storageKey, id);
  }

  function setConfig(config: ViewConfig) {
    if (!editable) return;
    mutations.updateView.mutate({ id: view.id, config }, { onError: (e) => toast.error(e.message) });
  }

  return (
    <DatabaseProvider workspaceId={workspaceId} db={db} editable={editable} pages={rows.data?.pages ?? {}}>
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2">
        <div className="flex flex-wrap items-center gap-1 border-b pb-1.5">
          <div role="tablist" aria-label="Views" className="flex min-w-0 flex-1 flex-wrap items-center gap-0.5">
            {db.views.map((v) => (
              <ViewTab key={v.id} view={v} active={v.id === view.id} onSelect={() => pick(v.id)} />
            ))}
            {editable && <AddViewButton onAdded={pick} />}
          </div>
          <div className="flex items-center gap-0.5">
            <AskBox onResult={setAsk} active={Boolean(ask)} />
            <FilterButton key={`f-${view.id}`} config={view.config} onConfig={setConfig} />
            <SortButton config={view.config} onConfig={setConfig} />
            <PropertiesButton config={view.config} onConfig={setConfig} />
            {editable && (
              <Button
                size="sm"
                className="ml-1 h-7"
                disabled={mutations.addRow.isPending}
                onClick={() => mutations.addRow.mutate({ title: "", values: valuesFromFilter(query.filter) }, { onError: (e) => toast.error(e.message) })}
              >
                <Plus className="size-3.5" /> New
              </Button>
            )}
          </div>
        </div>

        {ask && (
          <div className="bg-primary/5 flex flex-wrap items-center gap-2 rounded-md px-3 py-2 text-sm" role="status">
            <Sparkles className="text-primary size-4" />
            <span className="font-medium">{ask.explanation}</span>
            <span className="text-muted-foreground">
              · {rows.data?.rows.length ?? 0} {rows.data?.rows.length === 1 ? "row" : "rows"} for “{ask.question}”
            </span>
            <div className="ml-auto flex gap-1">
              {editable && (
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7"
                  onClick={() =>
                    mutations.addView.mutate(
                      { name: ask.explanation.slice(0, 60), type: view.type, config: { ...view.config, filter: ask.query.filter ?? null, sorts: query.sorts ?? [] } },
                      {
                        onSuccess: (v) => {
                          pick(v.id);
                          toast.success("Saved as a view");
                        },
                        onError: (e) => toast.error(e.message),
                      },
                    )
                  }
                >
                  Save as view
                </Button>
              )}
              <Button variant="ghost" size="sm" className="h-7" onClick={() => setAsk(null)}>
                <X className="size-3.5" /> Clear
              </Button>
            </div>
          </div>
        )}

        {rows.isPending ? (
          <Skeleton className="h-48 w-full" />
        ) : rows.error ? (
          <p className="text-destructive text-sm">{rows.error.message}</p>
        ) : (
          <div className={cn("transition-opacity", rows.isPlaceholderData && "opacity-60")}>
            {view.type === "board" ? (
              <BoardView view={view} rows={rows.data.rows} onConfig={setConfig} newRowValues={valuesFromFilter(query.filter)} />
            ) : view.type === "calendar" ? (
              <CalendarView view={view} rows={rows.data.rows} onConfig={setConfig} newRowValues={valuesFromFilter(query.filter)} />
            ) : (
              <TableView view={view} rows={rows.data.rows} onConfig={setConfig} newRowValues={valuesFromFilter(query.filter)} />
            )}
          </div>
        )}
      </div>
    </DatabaseProvider>
  );
}

function ViewTab({ view, active, onSelect }: { view: DbView; active: boolean; onSelect: () => void }) {
  const { editable, mutations, db } = useDb();
  const Icon = viewIcon(view.type);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(view.name);
  if (renaming) {
    return (
      <Input
        autoFocus
        value={name}
        aria-label="View name"
        onChange={(e) => setName(e.target.value)}
        onBlur={() => {
          setRenaming(false);
          if (name.trim() && name !== view.name) mutations.updateView.mutate({ id: view.id, name: name.trim() });
        }}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        className="h-7 w-36"
      />
    );
  }
  return (
    <div className={cn("group/tab flex items-center rounded-md", active && "bg-muted")}>
      <button
        type="button"
        role="tab"
        aria-selected={active}
        onClick={onSelect}
        className={cn("flex h-7 items-center gap-1.5 rounded-md px-2 text-sm", active ? "font-medium" : "text-muted-foreground hover:text-foreground")}
      >
        <Icon className="size-3.5" /> {view.name}
      </button>
      {editable && active && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" aria-label={`${view.name} view options`} className="text-muted-foreground hover:text-foreground grid h-7 w-5 place-items-center">
              <MoreHorizontal className="size-3.5" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-44">
            <DropdownMenuItem onSelect={() => setRenaming(true)}>Rename</DropdownMenuItem>
            {VIEW_TYPES.filter((t) => t.type !== view.type).map((t) => (
              <DropdownMenuItem
                key={t.type}
                onSelect={() => mutations.updateView.mutate({ id: view.id, type: t.type }, { onError: (e) => toast.error(e.message) })}
              >
                <t.icon className="size-3.5" /> Show as {t.label.toLowerCase()}
              </DropdownMenuItem>
            ))}
            {db.views.length > 1 && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={() => mutations.deleteView.mutate(view.id)}>
                  Delete view
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}

function AddViewButton({ onAdded }: { onAdded: (id: string) => void }) {
  const { mutations } = useDb();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label="Add a view" className="text-muted-foreground size-7">
          <Plus className="size-3.5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {VIEW_TYPES.map((t) => (
          <DropdownMenuItem
            key={t.type}
            onSelect={() =>
              mutations.addView.mutate(
                { name: t.label, type: t.type, config: {} },
                { onSuccess: (v) => onAdded(v.id), onError: (e) => toast.error(e.message) },
              )
            }
          >
            <t.icon className="size-3.5" /> {t.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function AskBox({ onResult, active }: { onResult: (ask: Ask | null) => void; active: boolean }) {
  const { workspaceId, db } = useDb();
  const ask = useAskDatabase(workspaceId, db.page.id);
  const [question, setQuestion] = useState("");
  const input = useRef<HTMLInputElement>(null);
  function submit(e: React.FormEvent) {
    e.preventDefault();
    const q = question.trim();
    if (q.length < 2) return;
    ask.mutate(q, {
      onSuccess: (r) => onResult({ question: q, explanation: r.explanation, query: r.query }),
      onError: (error) => toast.error(error.message),
    });
  }
  return (
    <form onSubmit={submit} className={cn("relative mr-1 flex items-center", active && "text-primary")} role="search">
      {ask.isPending ? (
        <Loader2 className="text-muted-foreground pointer-events-none absolute left-2 size-3.5 animate-spin" />
      ) : (
        <Sparkles className="text-muted-foreground pointer-events-none absolute left-2 size-3.5" />
      )}
      <Input
        ref={input}
        value={question}
        onChange={(e) => setQuestion(e.target.value)}
        placeholder="Ask your database…"
        aria-label="Ask your database"
        disabled={ask.isPending}
        className="h-7 w-44 pl-7 text-sm focus:w-72 md:w-56"
      />
    </form>
  );
}
