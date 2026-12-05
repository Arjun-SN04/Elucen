"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api, unwrap, type Schemas } from "@/lib/api";

export type Analytics = Schemas["AnalyticsOut"];
export type EvalSet = Schemas["EvalSetOut"];
export type EvalSetDetail = Schemas["EvalSetDetail"];
export type EvalRunSummary = Schemas["EvalRunSummary"];
export type EvalRun = Schemas["EvalRunOut"];
export type EvalScores = Schemas["EvalScores"];

export const insightKeys = {
  analytics: (wid: string, days: number) => ["workspaces", wid, "analytics", days] as const,
  sets: (wid: string) => ["workspaces", wid, "eval-sets"] as const,
  set: (wid: string, id: string) => ["workspaces", wid, "eval-sets", id] as const,
  runs: (wid: string, id: string) => ["workspaces", wid, "eval-sets", id, "runs"] as const,
  run: (wid: string, id: string) => ["workspaces", wid, "eval-runs", id] as const,
};

const ws = (wid: string) => ({ path: { workspace_id: wid } });

export function useAnalytics(wid: string, days: number) {
  return useQuery({
    queryKey: insightKeys.analytics(wid, days),
    queryFn: async () =>
      unwrap(await api.GET("/v1/workspaces/{workspace_id}/analytics", { params: { ...ws(wid), query: { days } } })),
  });
}

export function useEvalSets(wid: string) {
  return useQuery({
    queryKey: insightKeys.sets(wid),
    queryFn: async () => unwrap(await api.GET("/v1/workspaces/{workspace_id}/eval-sets", { params: ws(wid) })),
  });
}

export function useEvalSet(wid: string, id: string) {
  return useQuery({
    queryKey: insightKeys.set(wid, id),
    queryFn: async () =>
      unwrap(
        await api.GET("/v1/workspaces/{workspace_id}/eval-sets/{set_id}", {
          params: { path: { workspace_id: wid, set_id: id } },
        }),
      ),
  });
}

export function useEvalRuns(wid: string, setId: string) {
  return useQuery({
    queryKey: insightKeys.runs(wid, setId),
    queryFn: async () =>
      unwrap(
        await api.GET("/v1/workspaces/{workspace_id}/eval-sets/{set_id}/runs", {
          params: { path: { workspace_id: wid, set_id: setId } },
        }),
      ),
  });
}

export function useEvalRun(wid: string, id: string | null) {
  return useQuery({
    queryKey: insightKeys.run(wid, id ?? ""),
    enabled: Boolean(id),
    queryFn: async () =>
      unwrap(
        await api.GET("/v1/workspaces/{workspace_id}/eval-runs/{run_id}", {
          params: { path: { workspace_id: wid, run_id: id ?? "" } },
        }),
      ),
  });
}

export function useEvalActions(wid: string, setId?: string) {
  const qc = useQueryClient();
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: insightKeys.sets(wid) });
    if (setId) void qc.invalidateQueries({ queryKey: insightKeys.runs(wid, setId) });
  };
  const setPath = { path: { workspace_id: wid, set_id: setId ?? "" } };
  return {
    createSet: useMutation({
      mutationFn: async (body: { name: string; description: string }) =>
        unwrap(await api.POST("/v1/workspaces/{workspace_id}/eval-sets", { params: ws(wid), body })),
      onSuccess: refresh,
    }),
    deleteSet: useMutation({
      mutationFn: async () => unwrap(await api.DELETE("/v1/workspaces/{workspace_id}/eval-sets/{set_id}", { params: setPath })),
      onSuccess: refresh,
    }),
    addCases: useMutation({
      mutationFn: async (cases: { question: string; reference?: string | null }[]) =>
        unwrap(
          await api.POST("/v1/workspaces/{workspace_id}/eval-sets/{set_id}/cases", { params: setPath, body: { cases } }),
        ),
      onSuccess: refresh,
    }),
    deleteCase: useMutation({
      mutationFn: async (caseId: string) =>
        unwrap(
          await api.DELETE("/v1/workspaces/{workspace_id}/eval-cases/{case_id}", {
            params: { path: { workspace_id: wid, case_id: caseId } },
          }),
        ),
      onSuccess: refresh,
    }),
    startRun: useMutation({
      mutationFn: async (label: string) =>
        unwrap(
          await api.POST("/v1/workspaces/{workspace_id}/eval-sets/{set_id}/runs", { params: setPath, body: { label } }),
        ),
      onSuccess: refresh,
    }),
  };
}
