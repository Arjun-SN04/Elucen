"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";

import { pageKeys } from "@/hooks/use-pages";
import { api, unwrap, type Schemas } from "@/lib/api";
import { localISODate } from "@/lib/db-format";

export type Database = Schemas["DatabaseOut"];
export type DbProperty = Schemas["PropertyOut"];
export type DbView = Schemas["ViewOut"];
export type ViewConfig = Schemas["ViewConfig-Output"];
export type DbRow = Schemas["RowOut"];
export type RowsResult = Schemas["RowsOut"];
export type ViewQuery = Schemas["ViewQuery-Input"];
export type FilterGroup = Schemas["FilterGroup-Input"];
export type Condition = Schemas["Condition"];
export type Sort = Schemas["Sort"];
export type DbTemplate = Schemas["TemplateOut"];
export type PropertyType = DbProperty["type"];
export type SelectOption = { id: string; name: string; color: string };

export const dbKeys = {
  all: (wid: string) => ["workspaces", wid, "databases"] as const,
  detail: (wid: string, did: string) => ["workspaces", wid, "databases", did] as const,
  rows: (wid: string, did: string) => ["workspaces", wid, "databases", did, "rows"] as const,
  query: (wid: string, did: string, q: ViewQuery) => ["workspaces", wid, "databases", did, "rows", q] as const,
  row: (wid: string, did: string, rid: string) => ["workspaces", wid, "databases", did, "row", rid] as const,
  templates: (wid: string) => ["workspaces", wid, "database-templates"] as const,
};

const dbPath = (wid: string, did: string) => ({ path: { workspace_id: wid, database_id: did } });

export function optionsOf(prop: DbProperty): SelectOption[] {
  const raw = (prop.config as { options?: SelectOption[] }).options;
  return Array.isArray(raw) ? raw : [];
}

export function useDatabase(workspaceId: string, databaseId: string | null) {
  return useQuery({
    queryKey: dbKeys.detail(workspaceId, databaseId ?? ""),
    queryFn: async () =>
      unwrap(await api.GET("/v1/workspaces/{workspace_id}/databases/{database_id}", { params: dbPath(workspaceId, databaseId!) })),
    enabled: Boolean(databaseId),
  });
}

export function useRows(workspaceId: string, databaseId: string, query: ViewQuery, enabled = true) {
  return useQuery({
    queryKey: dbKeys.query(workspaceId, databaseId, query),
    queryFn: async () =>
      unwrap(
        await api.POST("/v1/workspaces/{workspace_id}/databases/{database_id}/query", {
          params: dbPath(workspaceId, databaseId),
          body: { query, today: localISODate(new Date()) },
        }),
      ),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useRow(workspaceId: string, databaseId: string | null, rowId: string) {
  return useQuery({
    queryKey: dbKeys.row(workspaceId, databaseId ?? "", rowId),
    queryFn: async () =>
      unwrap(
        await api.GET("/v1/workspaces/{workspace_id}/databases/{database_id}/rows/{row_id}", {
          params: { path: { workspace_id: workspaceId, database_id: databaseId!, row_id: rowId } },
        }),
      ),
    enabled: Boolean(databaseId),
  });
}

export function useDatabaseTemplates(workspaceId: string, enabled: boolean) {
  return useQuery({
    queryKey: dbKeys.templates(workspaceId),
    queryFn: async () =>
      unwrap(await api.GET("/v1/workspaces/{workspace_id}/database-templates", { params: { path: { workspace_id: workspaceId } } })),
    enabled,
    staleTime: Number.POSITIVE_INFINITY,
  });
}

export function useCreateDatabase(workspaceId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: Schemas["DatabaseCreate"]) =>
      unwrap(await api.POST("/v1/workspaces/{workspace_id}/databases", { params: { path: { workspace_id: workspaceId } }, body })),
    onSuccess: (db) => {
      qc.setQueryData(dbKeys.detail(workspaceId, db.page.id), db);
      void qc.invalidateQueries({ queryKey: pageKeys.list(workspaceId) });
    },
  });
}

/** Refetch the database's structure and rows (after anything that changes them). */
function refresh(qc: QueryClient, wid: string, did: string) {
  void qc.invalidateQueries({ queryKey: dbKeys.detail(wid, did) });
  void qc.invalidateQueries({ queryKey: dbKeys.rows(wid, did) });
}

/** Apply a change to every cached result list of this database (optimistic edits). */
export function patchRowCaches(qc: QueryClient, wid: string, did: string, rowId: string, patch: (row: DbRow) => DbRow) {
  qc.setQueriesData<RowsResult>({ queryKey: dbKeys.rows(wid, did) }, (old) =>
    old ? { ...old, rows: old.rows.map((r) => (r.id === rowId ? patch(r) : r)) } : old,
  );
  qc.setQueryData<RowsResult>(dbKeys.row(wid, did, rowId), (old) =>
    old ? { ...old, rows: old.rows.map((r) => (r.id === rowId ? patch(r) : r)) } : old,
  );
}

export function useDatabaseMutations(workspaceId: string, databaseId: string) {
  const qc = useQueryClient();
  const params = dbPath(workspaceId, databaseId);
  const done = { onSettled: () => refresh(qc, workspaceId, databaseId) };

  const addProperty = useMutation({
    mutationFn: async (body: Schemas["PropertyCreate"]) =>
      unwrap(await api.POST("/v1/workspaces/{workspace_id}/databases/{database_id}/properties", { params, body })),
    ...done,
  });
  const updateProperty = useMutation({
    mutationFn: async ({ id, ...body }: Schemas["PropertyUpdate"] & { id: string }) =>
      unwrap(
        await api.PATCH("/v1/workspaces/{workspace_id}/databases/{database_id}/properties/{property_id}", {
          params: { path: { ...params.path, property_id: id } },
          body,
        }),
      ),
    ...done,
  });
  const moveProperty = useMutation({
    mutationFn: async ({ id, ...body }: Schemas["PropertyMove"] & { id: string }) =>
      unwrap(
        await api.POST("/v1/workspaces/{workspace_id}/databases/{database_id}/properties/{property_id}/move", {
          params: { path: { ...params.path, property_id: id } },
          body,
        }),
      ),
    ...done,
  });
  const deleteProperty = useMutation({
    mutationFn: async (id: string) =>
      unwrap(
        await api.DELETE("/v1/workspaces/{workspace_id}/databases/{database_id}/properties/{property_id}", {
          params: { path: { ...params.path, property_id: id } },
        }),
      ),
    ...done,
  });
  const fill = useMutation({
    mutationFn: async ({ id, onlyMissing }: { id: string; onlyMissing: boolean }) =>
      unwrap(
        await api.POST("/v1/workspaces/{workspace_id}/databases/{database_id}/properties/{property_id}/fill", {
          params: { path: { ...params.path, property_id: id } },
          body: { only_missing: onlyMissing },
        }),
      ),
    onSettled: () => void qc.invalidateQueries({ queryKey: dbKeys.detail(workspaceId, databaseId) }),
  });

  const addView = useMutation({
    mutationFn: async (body: Schemas["ViewCreate"]) =>
      unwrap(await api.POST("/v1/workspaces/{workspace_id}/databases/{database_id}/views", { params, body })),
    ...done,
  });
  const updateView = useMutation({
    mutationFn: async ({ id, ...body }: Schemas["ViewUpdate"] & { id: string }) =>
      unwrap(
        await api.PATCH("/v1/workspaces/{workspace_id}/databases/{database_id}/views/{view_id}", {
          params: { path: { ...params.path, view_id: id } },
          body,
        }),
      ),
    onMutate: ({ id, ...body }) => {
      // Show column widths, filters and grouping right away.
      qc.setQueryData<Database>(dbKeys.detail(workspaceId, databaseId), (old) =>
        old
          ? {
              ...old,
              views: old.views.map((v) =>
                v.id === id ? { ...v, ...(body.name ? { name: body.name } : {}), ...(body.type ? { type: body.type } : {}), config: (body.config as ViewConfig | null | undefined) ?? v.config } : v,
              ),
            }
          : old,
      );
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: dbKeys.detail(workspaceId, databaseId) }),
  });
  const deleteView = useMutation({
    mutationFn: async (id: string) =>
      unwrap(
        await api.DELETE("/v1/workspaces/{workspace_id}/databases/{database_id}/views/{view_id}", {
          params: { path: { ...params.path, view_id: id } },
        }),
      ),
    ...done,
  });

  const addRow = useMutation({
    mutationFn: async (body: Schemas["RowCreate"]) =>
      unwrap(await api.POST("/v1/workspaces/{workspace_id}/databases/{database_id}/rows", { params, body })),
    onSettled: () => void qc.invalidateQueries({ queryKey: dbKeys.rows(workspaceId, databaseId) }),
  });
  const updateRow = useMutation({
    mutationFn: async ({ id, ...body }: Schemas["RowUpdate"] & { id: string }) =>
      unwrap(
        await api.PATCH("/v1/workspaces/{workspace_id}/databases/{database_id}/rows/{row_id}", {
          params: { path: { ...params.path, row_id: id } },
          body,
        }),
      ),
    onMutate: ({ id, title, values }) => {
      patchRowCaches(qc, workspaceId, databaseId, id, (row) => {
        const merged = { ...row.values };
        for (const [k, v] of Object.entries(values ?? {})) {
          if (v === null) delete merged[k];
          else merged[k] = v;
        }
        return { ...row, title: title ?? row.title, values: merged };
      });
      if (title !== undefined) {
        qc.setQueryData(pageKeys.detail(workspaceId, id), (old: Schemas["PageDetailOut"] | undefined) =>
          old ? { ...old, title } : old,
        );
      }
    },
    // Re-sort and re-filter with the new values.
    onSettled: () => void qc.invalidateQueries({ queryKey: dbKeys.rows(workspaceId, databaseId) }),
  });
  const deleteRow = useMutation({
    mutationFn: async (id: string) =>
      unwrap(
        await api.DELETE("/v1/workspaces/{workspace_id}/databases/{database_id}/rows/{row_id}", {
          params: { path: { ...params.path, row_id: id } },
        }),
      ),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: dbKeys.rows(workspaceId, databaseId) });
      void qc.invalidateQueries({ queryKey: pageKeys.trash(workspaceId) });
    },
  });

  return { addProperty, updateProperty, moveProperty, deleteProperty, fill, addView, updateView, deleteView, addRow, updateRow, deleteRow };
}

export function useAskDatabase(workspaceId: string, databaseId: string) {
  return useMutation({
    mutationFn: async (question: string) =>
      unwrap(
        await api.POST("/v1/workspaces/{workspace_id}/databases/{database_id}/ask", {
          params: dbPath(workspaceId, databaseId),
          body: { question, today: localISODate(new Date()) },
        }),
      ),
  });
}
