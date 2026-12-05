"use client";

import { Skeleton } from "@/components/ui/skeleton";
import { EditableCell } from "@/components/database/cells";
import { DatabaseProvider, useDb } from "@/components/database/context";
import { AddPropertyButton, PropertyHeader } from "@/components/database/property-menu";
import { useDatabase, useRow } from "@/hooks/use-databases";

/** A row page's values, shown under its title. */
export function RowProperties({ workspaceId, databaseId, rowId, editable }: { workspaceId: string; databaseId: string; rowId: string; editable: boolean }) {
  const db = useDatabase(workspaceId, databaseId);
  const row = useRow(workspaceId, databaseId, rowId);
  if (db.isPending || row.isPending) return <Skeleton className="mt-4 h-24 w-full" />;
  if (!db.data || !row.data?.rows[0]) return null;
  return (
    <DatabaseProvider workspaceId={workspaceId} db={db.data} editable={editable} pages={row.data.pages}>
      <RowFields rowIndex={0} rows={row.data.rows} />
    </DatabaseProvider>
  );
}

function RowFields({ rows, rowIndex }: { rows: NonNullable<ReturnType<typeof useRow>["data"]>["rows"]; rowIndex: number }) {
  const { db, editable } = useDb();
  const row = rows[rowIndex]!;
  return (
    <section aria-label="Properties" className="mt-4 grid gap-0.5 border-b pb-4">
      {db.properties.map((p) => (
        <div key={p.id} className="grid grid-cols-[10rem_1fr] items-start gap-2 text-sm">
          <PropertyHeader prop={p} className="h-8 rounded px-1.5" />
          <EditableCell prop={p} row={row} compact className="min-h-8 w-full rounded px-1.5 py-1" />
        </div>
      ))}
      {editable && (
        <div className="text-muted-foreground flex items-center gap-1 px-1.5 text-sm">
          <AddPropertyButton className="size-7 rounded" afterId={db.properties.at(-1)?.id} />
          <span>Add a property</span>
        </div>
      )}
    </section>
  );
}
