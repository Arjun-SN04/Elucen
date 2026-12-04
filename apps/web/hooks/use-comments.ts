"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api, unwrap, type Schemas } from "@/lib/api";

export type PageComment = Schemas["CommentOut"];

export interface Thread {
  root: PageComment;
  replies: PageComment[];
}

const key = (wid: string, pid: string) => ["workspaces", wid, "pages", "comments", pid] as const;
const path = (wid: string, pid: string) => ({ path: { workspace_id: wid, page_id: pid } });
const commentPath = (wid: string, pid: string, cid: string) => ({
  path: { workspace_id: wid, page_id: pid, comment_id: cid },
});

/** Comments grouped into threads, oldest thread first. */
export function toThreads(comments: PageComment[]): Thread[] {
  const threads = new Map<string, Thread>();
  for (const c of comments) if (!c.parent_id) threads.set(c.id, { root: c, replies: [] });
  for (const c of comments) if (c.parent_id) threads.get(c.parent_id)?.replies.push(c);
  return [...threads.values()];
}

export function useComments(workspaceId: string, pageId: string) {
  return useQuery({
    queryKey: key(workspaceId, pageId),
    queryFn: async () =>
      unwrap(
        await api.GET("/v1/workspaces/{workspace_id}/pages/{page_id}/comments", { params: path(workspaceId, pageId) }),
      ),
    // Others' comments show up without a reload.
    refetchInterval: 20_000,
  });
}

function useInvalidate(workspaceId: string, pageId: string) {
  const qc = useQueryClient();
  return () => void qc.invalidateQueries({ queryKey: key(workspaceId, pageId) });
}

export function useCreateComment(workspaceId: string, pageId: string) {
  const invalidate = useInvalidate(workspaceId, pageId);
  return useMutation({
    mutationFn: async (body: Schemas["CommentCreate"]) =>
      unwrap(
        await api.POST("/v1/workspaces/{workspace_id}/pages/{page_id}/comments", {
          params: path(workspaceId, pageId),
          body,
        }),
      ),
    onSuccess: invalidate,
  });
}

export function useUpdateComment(workspaceId: string, pageId: string) {
  const invalidate = useInvalidate(workspaceId, pageId);
  return useMutation({
    mutationFn: async ({ id, ...body }: Schemas["CommentUpdate"] & { id: string }) =>
      unwrap(
        await api.PATCH("/v1/workspaces/{workspace_id}/pages/{page_id}/comments/{comment_id}", {
          params: commentPath(workspaceId, pageId, id),
          body,
        }),
      ),
    onSuccess: invalidate,
  });
}

export function useDeleteComment(workspaceId: string, pageId: string) {
  const invalidate = useInvalidate(workspaceId, pageId);
  return useMutation({
    mutationFn: async (id: string) =>
      unwrap(
        await api.DELETE("/v1/workspaces/{workspace_id}/pages/{page_id}/comments/{comment_id}", {
          params: commentPath(workspaceId, pageId, id),
        }),
      ),
    onSuccess: invalidate,
  });
}

export function useResolveComment(workspaceId: string, pageId: string) {
  const invalidate = useInvalidate(workspaceId, pageId);
  return useMutation({
    mutationFn: async ({ id, resolved }: { id: string; resolved: boolean }) =>
      unwrap(
        await api.POST("/v1/workspaces/{workspace_id}/pages/{page_id}/comments/{comment_id}/resolve", {
          params: commentPath(workspaceId, pageId, id),
          body: { resolved },
        }),
      ),
    onSuccess: invalidate,
  });
}
