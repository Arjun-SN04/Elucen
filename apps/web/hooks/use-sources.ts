"use client";

import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from "@tanstack/react-query";

import { api, ApiError, unwrap, type Schemas } from "@/lib/api";

export type Source = Schemas["SourceOut"];
type SourcePage = Schemas["Page_SourceOut_"];

export const sourceKeys = {
  all: (wid: string) => ["workspaces", wid, "sources"] as const,
  list: (wid: string) => ["workspaces", wid, "sources", "list"] as const,
  detail: (wid: string, sid: string) => ["workspaces", wid, "sources", "detail", sid] as const,
  chunks: (wid: string, sid: string) => ["workspaces", wid, "sources", "chunks", sid] as const,
  text: (wid: string, sid: string) => ["workspaces", wid, "sources", "text", sid] as const,
  fileUrl: (wid: string, sid: string) => ["workspaces", wid, "sources", "file-url", sid] as const,
  suggestions: (wid: string) => ["workspaces", wid, "suggested-questions"] as const,
};

const path = (wid: string, sid: string) => ({ path: { workspace_id: wid, source_id: sid } });

export function isProcessing(source: Pick<Source, "status">): boolean {
  return source.status === "pending" || source.status === "processing";
}

export function useSources(workspaceId: string) {
  return useInfiniteQuery({
    queryKey: sourceKeys.list(workspaceId),
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) =>
      unwrap(
        await api.GET("/v1/workspaces/{workspace_id}/sources", {
          params: { path: { workspace_id: workspaceId }, query: { limit: 50, cursor: pageParam } },
        }),
      ),
    getNextPageParam: (last) => last.next_cursor ?? undefined,
  });
}

/** Every ready source (for the chat scope picker). */
export function useReadySources(workspaceId: string) {
  return useQuery({
    queryKey: [...sourceKeys.list(workspaceId), "ready"],
    queryFn: async () => {
      const all: Source[] = [];
      let cursor: string | undefined;
      do {
        const page = unwrap(
          await api.GET("/v1/workspaces/{workspace_id}/sources", {
            params: { path: { workspace_id: workspaceId }, query: { limit: 100, cursor, status: "ready" } },
          }),
        );
        all.push(...page.items);
        cursor = page.next_cursor ?? undefined;
      } while (cursor);
      return all;
    },
  });
}

export function useSource(workspaceId: string, sourceId: string | null) {
  return useQuery({
    queryKey: sourceKeys.detail(workspaceId, sourceId ?? ""),
    enabled: !!sourceId,
    queryFn: async () =>
      unwrap(await api.GET("/v1/workspaces/{workspace_id}/sources/{source_id}", { params: path(workspaceId, sourceId!) })),
    retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 2,
  });
}

export function useSourceChunks(workspaceId: string, sourceId: string) {
  return useInfiniteQuery({
    queryKey: sourceKeys.chunks(workspaceId, sourceId),
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) =>
      unwrap(
        await api.GET("/v1/workspaces/{workspace_id}/sources/{source_id}/chunks", {
          params: { ...path(workspaceId, sourceId), query: { limit: 20, cursor: pageParam } },
        }),
      ),
    getNextPageParam: (last) => last.next_cursor ?? undefined,
  });
}

export function useSourceText(workspaceId: string, sourceId: string | null, enabled = true) {
  return useQuery({
    queryKey: sourceKeys.text(workspaceId, sourceId ?? ""),
    enabled: enabled && !!sourceId,
    staleTime: Infinity,
    queryFn: async () =>
      unwrap(
        await api.GET("/v1/workspaces/{workspace_id}/sources/{source_id}/text", { params: path(workspaceId, sourceId!) }),
      ).text,
  });
}

/** A short-lived download URL for the source's file; refreshed well before it expires. */
export function useSourceFileUrl(workspaceId: string, sourceId: string | null, enabled = true) {
  return useQuery({
    queryKey: sourceKeys.fileUrl(workspaceId, sourceId ?? ""),
    enabled: enabled && !!sourceId,
    staleTime: 5 * 60_000,
    queryFn: async () =>
      unwrap(
        await api.GET("/v1/workspaces/{workspace_id}/sources/{source_id}/file-url", {
          params: path(workspaceId, sourceId!),
        }),
      ).url,
  });
}

export function useSuggestedQuestions(workspaceId: string) {
  return useQuery({
    queryKey: sourceKeys.suggestions(workspaceId),
    queryFn: async () =>
      unwrap(
        await api.GET("/v1/workspaces/{workspace_id}/suggested-questions", {
          params: { path: { workspace_id: workspaceId } },
        }),
      ).items,
  });
}

/** Apply a change to a source wherever it is cached. */
export function patchSourceCaches(
  qc: QueryClient,
  workspaceId: string,
  sourceId: string,
  patch: (source: Source) => Source,
): void {
  qc.setQueryData<InfiniteData<SourcePage>>(sourceKeys.list(workspaceId), (data) =>
    data
      ? {
          ...data,
          pages: data.pages.map((page) => ({
            ...page,
            items: page.items.map((s) => (s.id === sourceId ? patch(s) : s)),
          })),
        }
      : data,
  );
  qc.setQueryData<Source>(sourceKeys.detail(workspaceId, sourceId), (s) => (s ? patch(s) : s));
}

function prependSource(qc: QueryClient, workspaceId: string, source: Source): void {
  qc.setQueryData<InfiniteData<SourcePage>>(sourceKeys.list(workspaceId), (data) => {
    if (!data) return data;
    const [first, ...rest] = data.pages;
    if (!first) return data;
    return { ...data, pages: [{ ...first, items: [source, ...first.items.filter((s) => s.id !== source.id)] }, ...rest] };
  });
}

function putFile(url: string, file: File, headers: Record<string, string>, onProgress?: (fraction: number) => void) {
  // XHR rather than fetch: fetch can't report upload progress.
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    for (const [key, value] of Object.entries(headers)) xhr.setRequestHeader(key, value);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.(event.loaded / event.total);
    };
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(new ApiError(xhr.status, "upload_failed", "The upload failed. Please try again."));
    xhr.onerror = () => reject(new ApiError(0, "upload_failed", "The upload failed. Check your connection and try again."));
    xhr.send(file);
  });
}

export function useUploadFile(workspaceId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ file, onProgress }: { file: File; onProgress?: (fraction: number) => void }) => {
      const ticket = unwrap(
        await api.POST("/v1/workspaces/{workspace_id}/sources/upload-url", {
          params: { path: { workspace_id: workspaceId } },
          body: { filename: file.name, size_bytes: file.size },
        }),
      );
      await putFile(ticket.upload_url, file, ticket.headers, onProgress);
      return unwrap(
        await api.POST("/v1/workspaces/{workspace_id}/sources", {
          params: { path: { workspace_id: workspaceId } },
          body: { kind: "file", storage_key: ticket.storage_key, filename: file.name },
        }),
      );
    },
    onSuccess: (source) => prependSource(qc, workspaceId, source),
  });
}

export function useAddLink(workspaceId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: { url: string; title?: string }) =>
      unwrap(
        await api.POST("/v1/workspaces/{workspace_id}/sources", {
          params: { path: { workspace_id: workspaceId } },
          body: { kind: "link", url: body.url, title: body.title || null },
        }),
      ),
    onSuccess: (source) => prependSource(qc, workspaceId, source),
  });
}

export function useImportFromDrive(workspaceId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: { accessToken: string; fileIds: string[] }) =>
      unwrap(
        await api.POST("/v1/workspaces/{workspace_id}/sources/google-drive", {
          params: { path: { workspace_id: workspaceId } },
          body: { access_token: body.accessToken, file_ids: body.fileIds },
        }),
      ),
    onSuccess: (result) => {
      for (const source of [...result.sources].reverse()) prependSource(qc, workspaceId, source);
    },
  });
}

export function useRetrySource(workspaceId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (sourceId: string) =>
      unwrap(
        await api.POST("/v1/workspaces/{workspace_id}/sources/{source_id}/retry", { params: path(workspaceId, sourceId) }),
      ),
    onSuccess: (source) => patchSourceCaches(qc, workspaceId, source.id, () => source),
  });
}

export function useDeleteSource(workspaceId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (sourceId: string) => {
      const result = await api.DELETE("/v1/workspaces/{workspace_id}/sources/{source_id}", {
        params: path(workspaceId, sourceId),
      });
      if (!result.response.ok) unwrap(result);
      return sourceId;
    },
    onSuccess: (sourceId) => {
      qc.setQueryData<InfiniteData<SourcePage>>(sourceKeys.list(workspaceId), (data) =>
        data
          ? { ...data, pages: data.pages.map((p) => ({ ...p, items: p.items.filter((s) => s.id !== sourceId) })) }
          : data,
      );
      qc.removeQueries({ queryKey: sourceKeys.detail(workspaceId, sourceId) });
      void qc.invalidateQueries({ queryKey: sourceKeys.all(workspaceId) });
      void qc.invalidateQueries({ queryKey: sourceKeys.suggestions(workspaceId) });
    },
  });
}

export function useUpdateSource(workspaceId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ sourceId, ...body }: { sourceId: string } & Schemas["SourceUpdate"]) =>
      unwrap(
        await api.PATCH("/v1/workspaces/{workspace_id}/sources/{source_id}", {
          params: path(workspaceId, sourceId),
          body,
        }),
      ),
    onSuccess: (source) => patchSourceCaches(qc, workspaceId, source.id, () => source),
  });
}

export function useRefreshSource(workspaceId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (sourceId: string) =>
      unwrap(
        await api.POST("/v1/workspaces/{workspace_id}/sources/{source_id}/refresh", {
          params: path(workspaceId, sourceId),
        }),
      ),
    onSuccess: (source) => patchSourceCaches(qc, workspaceId, source.id, () => source),
  });
}

export function useSummarizeSource(workspaceId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (sourceId: string) =>
      unwrap(
        await api.POST("/v1/workspaces/{workspace_id}/sources/{source_id}/summary", {
          params: path(workspaceId, sourceId),
        }),
      ),
    onSuccess: (source) => patchSourceCaches(qc, workspaceId, source.id, () => source),
  });
}

/** Web pages and videos can be fetched again; files can't. */
export function canRefresh(source: Pick<Source, "type" | "status">): boolean {
  return (source.type === "url" || source.type === "youtube") && !isProcessing(source);
}
