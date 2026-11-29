"use client";

import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type UseQueryResult,
} from "@tanstack/react-query";

import { api, unwrap, type Schemas } from "@/lib/api";
import type { Role } from "@/lib/roles";

export const queryKeys = {
  me: ["me"] as const,
  workspaces: ["workspaces"] as const,
  workspace: (id: string) => ["workspaces", id] as const,
  members: (id: string) => ["workspaces", id, "members"] as const,
  invitations: (id: string) => ["workspaces", id, "invitations"] as const,
  invitation: (token: string) => ["invitation", token] as const,
  usage: (id: string) => ["workspaces", id, "usage"] as const,
};

export function useMe(): UseQueryResult<Schemas["MeOut"]> {
  return useQuery({
    queryKey: queryKeys.me,
    queryFn: async () => unwrap(await api.GET("/v1/me")),
    staleTime: 5 * 60_000,
  });
}

export function useWorkspaces(): UseQueryResult<Schemas["WorkspaceOut"][]> {
  return useQuery({
    queryKey: queryKeys.workspaces,
    queryFn: async () => {
      const all: Schemas["WorkspaceOut"][] = [];
      let cursor: string | undefined;
      do {
        const page = unwrap(
          await api.GET("/v1/workspaces", { params: { query: { limit: 100, cursor } } }),
        );
        all.push(...page.items);
        cursor = page.next_cursor ?? undefined;
      } while (cursor);
      return all;
    },
  });
}

export function useWorkspace(workspaceId: string): UseQueryResult<Schemas["WorkspaceOut"]> {
  return useQuery({
    queryKey: queryKeys.workspace(workspaceId),
    queryFn: async () =>
      unwrap(await api.GET("/v1/workspaces/{workspace_id}", { params: { path: { workspace_id: workspaceId } } })),
    retry: (count, error) => !(error instanceof Error && "status" in error && error.status === 404) && count < 2,
  });
}

export function useCreateWorkspace() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: Schemas["WorkspaceCreate"]) => unwrap(await api.POST("/v1/workspaces", { body })),
    onSuccess: (ws) => {
      qc.setQueryData(queryKeys.workspace(ws.id), ws);
      void qc.invalidateQueries({ queryKey: queryKeys.workspaces, exact: true });
    },
  });
}

export function useUpdateWorkspace(workspaceId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: Schemas["WorkspaceUpdate"]) =>
      unwrap(
        await api.PATCH("/v1/workspaces/{workspace_id}", {
          params: { path: { workspace_id: workspaceId } },
          body,
        }),
      ),
    onSuccess: (ws) => {
      qc.setQueryData(queryKeys.workspace(ws.id), ws);
      void qc.invalidateQueries({ queryKey: queryKeys.workspaces, exact: true });
    },
  });
}

export function useDeleteWorkspace(workspaceId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () =>
      unwrap(
        await api.DELETE("/v1/workspaces/{workspace_id}", { params: { path: { workspace_id: workspaceId } } }),
      ),
    onSuccess: () => {
      qc.removeQueries({ queryKey: queryKeys.workspace(workspaceId) });
      void qc.invalidateQueries({ queryKey: queryKeys.workspaces, exact: true });
      void qc.invalidateQueries({ queryKey: queryKeys.me });
    },
  });
}

export function useWorkspaceUsage(workspaceId: string): UseQueryResult<Schemas["WorkspaceUsage"]> {
  return useQuery({
    queryKey: queryKeys.usage(workspaceId),
    queryFn: async () =>
      unwrap(
        await api.GET("/v1/workspaces/{workspace_id}/usage", { params: { path: { workspace_id: workspaceId } } }),
      ),
  });
}

export function useTransferOwnership(workspaceId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (userId: string) =>
      unwrap(
        await api.POST("/v1/workspaces/{workspace_id}/transfer-ownership", {
          params: { path: { workspace_id: workspaceId } },
          body: { user_id: userId },
        }),
      ),
    onSuccess: (ws) => {
      qc.setQueryData(queryKeys.workspace(ws.id), ws);
      void qc.invalidateQueries({ queryKey: queryKeys.members(workspaceId) });
      void qc.invalidateQueries({ queryKey: queryKeys.workspaces, exact: true });
    },
  });
}

export function useMembers(workspaceId: string) {
  return useInfiniteQuery({
    queryKey: queryKeys.members(workspaceId),
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) =>
      unwrap(
        await api.GET("/v1/workspaces/{workspace_id}/members", {
          params: { path: { workspace_id: workspaceId }, query: { limit: 50, cursor: pageParam } },
        }),
      ),
    getNextPageParam: (last) => last.next_cursor ?? undefined,
  });
}

export function useUpdateMember(workspaceId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ userId, role }: { userId: string; role: Role }) =>
      unwrap(
        await api.PATCH("/v1/workspaces/{workspace_id}/members/{user_id}", {
          params: { path: { workspace_id: workspaceId, user_id: userId } },
          body: { role },
        }),
      ),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: queryKeys.members(workspaceId) });
      void qc.invalidateQueries({ queryKey: queryKeys.workspace(workspaceId) });
    },
  });
}

export function useRemoveMember(workspaceId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (userId: string) =>
      unwrap(
        await api.DELETE("/v1/workspaces/{workspace_id}/members/{user_id}", {
          params: { path: { workspace_id: workspaceId, user_id: userId } },
        }),
      ),
    onSuccess: () => void qc.invalidateQueries({ queryKey: queryKeys.members(workspaceId) }),
  });
}

export function useInvitations(workspaceId: string, enabled: boolean): UseQueryResult<Schemas["InvitationOut"][]> {
  return useQuery({
    queryKey: queryKeys.invitations(workspaceId),
    enabled,
    queryFn: async () =>
      unwrap(
        await api.GET("/v1/workspaces/{workspace_id}/invitations", {
          params: { path: { workspace_id: workspaceId } },
        }),
      ),
  });
}

export function useCreateInvitation(workspaceId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: Schemas["InvitationCreate"]) =>
      unwrap(
        await api.POST("/v1/workspaces/{workspace_id}/invitations", {
          params: { path: { workspace_id: workspaceId } },
          body,
        }),
      ),
    onSuccess: () => void qc.invalidateQueries({ queryKey: queryKeys.invitations(workspaceId) }),
  });
}

export function useRevokeInvitation(workspaceId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (invitationId: string) =>
      unwrap(
        await api.DELETE("/v1/workspaces/{workspace_id}/invitations/{invitation_id}", {
          params: { path: { workspace_id: workspaceId, invitation_id: invitationId } },
        }),
      ),
    onSuccess: () => void qc.invalidateQueries({ queryKey: queryKeys.invitations(workspaceId) }),
  });
}

export function useInvitationPreview(token: string): UseQueryResult<Schemas["InvitationPreview"]> {
  return useQuery({
    queryKey: queryKeys.invitation(token),
    queryFn: async () =>
      unwrap(await api.GET("/v1/invitations/{token}", { params: { path: { token } } })),
    retry: false,
  });
}

export function useAcceptInvitation(token: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () =>
      unwrap(await api.POST("/v1/invitations/{token}/accept", { params: { path: { token } } })),
    onSuccess: (ws) => {
      qc.setQueryData(queryKeys.workspace(ws.id), ws);
      void qc.invalidateQueries({ queryKey: queryKeys.workspaces, exact: true });
    },
  });
}
