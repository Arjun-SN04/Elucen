"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api, unwrap, type Schemas } from "@/lib/api";

export type ApiKey = Schemas["ApiKeyOut"];

const keysKey = (wid: string) => ["workspaces", wid, "api-keys"] as const;
const ws = (wid: string) => ({ params: { path: { workspace_id: wid } } });

export function useApiKeys(wid: string, enabled = true) {
  return useQuery({
    queryKey: keysKey(wid),
    queryFn: async () => unwrap(await api.GET("/v1/workspaces/{workspace_id}/api-keys", ws(wid))),
    enabled,
  });
}

export function useCreateApiKey(wid: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (name: string) =>
      unwrap(await api.POST("/v1/workspaces/{workspace_id}/api-keys", { ...ws(wid), body: { name } })),
    onSuccess: () => qc.invalidateQueries({ queryKey: keysKey(wid) }),
  });
}

export function useRevokeApiKey(wid: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (keyId: string) =>
      unwrap(
        await api.DELETE("/v1/workspaces/{workspace_id}/api-keys/{key_id}", {
          params: { path: { workspace_id: wid, key_id: keyId } },
        }),
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: keysKey(wid) }),
  });
}
