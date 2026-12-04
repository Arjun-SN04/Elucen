"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api, unwrap, type Schemas } from "@/lib/api";

export type AppNotification = Schemas["NotificationOut"];

const keys = {
  all: (wid: string) => ["workspaces", wid, "notifications"] as const,
  list: (wid: string) => ["workspaces", wid, "notifications", "list"] as const,
  unread: (wid: string) => ["workspaces", wid, "notifications", "unread"] as const,
};
const wsPath = (wid: string) => ({ path: { workspace_id: wid } });

export function useUnreadCount(workspaceId: string) {
  return useQuery({
    queryKey: keys.unread(workspaceId),
    queryFn: async () =>
      unwrap(await api.GET("/v1/workspaces/{workspace_id}/notifications/unread-count", { params: wsPath(workspaceId) }))
        .unread,
    refetchInterval: 30_000,
  });
}

export function useNotifications(workspaceId: string, enabled: boolean) {
  return useQuery({
    queryKey: keys.list(workspaceId),
    enabled,
    queryFn: async () =>
      unwrap(await api.GET("/v1/workspaces/{workspace_id}/notifications", { params: wsPath(workspaceId) })),
  });
}

export function useMarkRead(workspaceId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (ids: string[] | null) =>
      unwrap(
        await api.POST("/v1/workspaces/{workspace_id}/notifications/read", {
          params: wsPath(workspaceId),
          body: ids ? { ids } : {},
        }),
      ),
    onSuccess: () => void qc.invalidateQueries({ queryKey: keys.all(workspaceId) }),
  });
}
