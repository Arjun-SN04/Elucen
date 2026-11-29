"use client";

import { openStream, StreamError, type WorkspaceEvent } from "@elucen/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import { patchSourceCaches, sourceKeys } from "@/hooks/use-sources";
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
