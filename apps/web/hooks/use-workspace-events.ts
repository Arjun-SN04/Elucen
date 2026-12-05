"use client";

import { openStream, StreamError, type WorkspaceEvent } from "@elucen/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import { dbKeys, patchRowCaches, type Database } from "@/hooks/use-databases";
import { patchSourceCaches, sourceKeys } from "@/hooks/use-sources";
import { insightKeys } from "@/hooks/use-insights";
import { addStep, patchRun, studioKeys } from "@/hooks/use-studio";
import { API_URL, getApiToken } from "@/lib/api";

const MAX_BACKOFF_MS = 30_000;

/**
 * Keeps a server-sent event stream open for the workspace and applies source progress to
 * the cached source lists, reconnecting with backoff when the connection drops.
 */
export function useWorkspaceEvents(workspaceId: string): void {
  const qc = useQueryClient();

  useEffect(() => {
    const controller = new AbortController();
    let attempt = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function connect() {
      try {
        const token = await getApiToken();
        const stream = openStream<WorkspaceEvent>({
          baseUrl: API_URL,
          path: `/v1/workspaces/${workspaceId}/events`,
          token,
          signal: controller.signal,
        });
        for await (const message of stream) {
          if (message.event === "ready") {
            attempt = 0;
            // Catch up on anything that changed while disconnected.
            void qc.invalidateQueries({ queryKey: sourceKeys.list(workspaceId) });
            continue;
          }
          if (message.event === "database") {
            const e = message.data;
            // An AI cell was filled: show it now; refetch the column's progress.
            if (e.row_id && e.value !== undefined) {
              patchRowCaches(qc, workspaceId, e.database_id, e.row_id, (row) => ({
                ...row,
                values: e.value === null ? row.values : { ...row.values, [e.property_id]: e.value },
              }));
            }
            qc.setQueryData<Database>(dbKeys.detail(workspaceId, e.database_id), (old) =>
              old
                ? {
                    ...old,
                    properties: old.properties.map((p) =>
                      p.id === e.property_id && p.config.run
                        ? { ...p, config: { ...p.config, run: { ...(p.config.run as object), status: e.status, done: e.done, failed: e.failed, total: e.total } } }
                        : p,
                    ),
                  }
                : old,
            );
            if (e.status !== "running") void qc.invalidateQueries({ queryKey: dbKeys.rows(workspaceId, e.database_id) });
            continue;
          }
          if (message.event === "agent") {
            const e = message.data;
            if (e.step) addStep(qc, workspaceId, e.run_id, e.step);
            patchRun(qc, workspaceId, e.run_id, (run) => ({
              ...run,
              status: e.status,
              tokens: e.tokens ?? run.tokens,
              error: e.error !== undefined ? e.error : run.error,
              result_page_id: e.result_page_id ?? run.result_page_id,
            }));
            if (e.status !== "running") {
              void qc.invalidateQueries({ queryKey: studioKeys.run(workspaceId, e.run_id) });
              // The report is a new page in the sidebar.
              if (e.result_page_id) void qc.invalidateQueries({ queryKey: ["workspaces", workspaceId, "pages"] });
            }
            continue;
          }
          if (message.event === "eval") {
            const e = message.data;
            void qc.invalidateQueries({ queryKey: insightKeys.runs(workspaceId, e.set_id) });
            void qc.invalidateQueries({ queryKey: insightKeys.run(workspaceId, e.run_id) });
            if (e.status === "done" || e.status === "failed") void qc.invalidateQueries({ queryKey: insightKeys.sets(workspaceId) });
            continue;
          }
          if (message.event === "studio") {
            const e = message.data;
            const [list, detail] =
              e.kind === "audio"
                ? [studioKeys.audios(workspaceId), studioKeys.audio(workspaceId, e.id)]
                : [studioKeys.sets(workspaceId), studioKeys.set(workspaceId, e.id)];
            void qc.invalidateQueries({ queryKey: list, exact: true });
            void qc.invalidateQueries({ queryKey: detail });
            continue;
          }
          if (message.event !== "source") continue;
          const event = message.data;
          patchSourceCaches(qc, workspaceId, event.source_id, (source) => ({
            ...source,
            status: event.status,
            progress: event.progress,
            error: event.status === "failed" ? event.message : null,
            title: event.title ?? source.title,
            chunk_count: event.chunk_count ?? source.chunk_count,
          }));
          if (event.status === "ready" || event.status === "failed") {
            void qc.invalidateQueries({ queryKey: sourceKeys.detail(workspaceId, event.source_id) });
            void qc.invalidateQueries({ queryKey: [...sourceKeys.list(workspaceId), "ready"] });
            void qc.invalidateQueries({ queryKey: sourceKeys.suggestions(workspaceId) });
          }
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        // A 404/403 means we lost access; don't keep retrying.
        if (error instanceof StreamError && (error.status === 404 || error.status === 403)) return;
      }
      if (controller.signal.aborted) return;
      const delay = Math.min(MAX_BACKOFF_MS, 1000 * 2 ** attempt) + Math.random() * 500;
      attempt += 1;
      timer = setTimeout(() => void connect(), delay);
    }

    void connect();
    return () => {
      controller.abort();
      if (timer) clearTimeout(timer);
    };
  }, [qc, workspaceId]);
}
