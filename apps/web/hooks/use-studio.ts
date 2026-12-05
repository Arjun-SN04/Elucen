"use client";

import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";

import { api, unwrap, type Schemas } from "@/lib/api";

export type Run = Schemas["RunOut"];
export type RunDetail = Schemas["RunDetail"];
export type Step = Schemas["StepOut"];
export type AudioOverview = Schemas["AudioOut"];
export type AudioDetail = Schemas["AudioDetail"];
export type ScriptLine = Schemas["ScriptLineOut"];
export type StudySet = Schemas["StudyOut"];
export type StudyDetail = Schemas["StudyDetail"];
export type StudyItem = Schemas["StudyItem"];

export const studioKeys = {
  runs: (wid: string) => ["workspaces", wid, "research"] as const,
  run: (wid: string, id: string) => ["workspaces", wid, "research", id] as const,
  audios: (wid: string) => ["workspaces", wid, "audio-overviews"] as const,
  audio: (wid: string, id: string) => ["workspaces", wid, "audio-overviews", id] as const,
  sets: (wid: string) => ["workspaces", wid, "study-sets"] as const,
  set: (wid: string, id: string) => ["workspaces", wid, "study-sets", id] as const,
};

const ws = (wid: string) => ({ path: { workspace_id: wid } });

export const isActive = (status: string) => !["done", "failed", "cancelled"].includes(status);

// ---------------------------------------------------------------------------- research

export function useRuns(wid: string) {
  return useQuery({
    queryKey: studioKeys.runs(wid),
    queryFn: async () => unwrap(await api.GET("/v1/workspaces/{workspace_id}/research", { params: ws(wid) })),
  });
}

export function useRun(wid: string, id: string) {
  return useQuery({
    queryKey: studioKeys.run(wid, id),
    queryFn: async () =>
      unwrap(await api.GET("/v1/workspaces/{workspace_id}/research/{run_id}", { params: { path: { workspace_id: wid, run_id: id } } })),
    // Events keep it live; poll slowly as a fallback while it runs.
    refetchInterval: (q) => (q.state.data && isActive(q.state.data.run.status) ? 15_000 : false),
  });
}

export function useStartResearch(wid: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: Schemas["ResearchCreate"]) =>
      unwrap(await api.POST("/v1/workspaces/{workspace_id}/research", { params: ws(wid), body })),
    onSuccess: (run) => {
      qc.setQueryData<Run[]>(studioKeys.runs(wid), (old) => [run, ...(old ?? [])]);
    },
  });
}

export function useRunActions(wid: string) {
  const qc = useQueryClient();
  const path = (id: string) => ({ params: { path: { workspace_id: wid, run_id: id } } });
  const cancel = useMutation({
    mutationFn: async (id: string) => unwrap(await api.POST("/v1/workspaces/{workspace_id}/research/{run_id}/cancel", path(id))),
    onSuccess: (run) => patchRun(qc, wid, run.id, () => run),
  });
  const remove = useMutation({
    mutationFn: async (id: string) => {
      unwrap(await api.DELETE("/v1/workspaces/{workspace_id}/research/{run_id}", path(id)));
      return id;
    },
    onSuccess: (id) => {
      qc.setQueryData<Run[]>(studioKeys.runs(wid), (old) => old?.filter((r) => r.id !== id));
      qc.removeQueries({ queryKey: studioKeys.run(wid, id) });
    },
  });
  return { cancel, remove };
}

/** Apply a change to a run in the list and detail caches. */
export function patchRun(qc: QueryClient, wid: string, id: string, fn: (run: Run) => Run) {
  qc.setQueryData<Run[]>(studioKeys.runs(wid), (old) => old?.map((r) => (r.id === id ? fn(r) : r)));
  qc.setQueryData<RunDetail>(studioKeys.run(wid, id), (old) => (old ? { ...old, run: fn(old.run) } : old));
}

/** Add a streamed step to a run's timeline (ignoring one already there). */
export function addStep(qc: QueryClient, wid: string, id: string, step: Step) {
  qc.setQueryData<RunDetail>(studioKeys.run(wid, id), (old) =>
    old && !old.steps.some((s) => s.id === step.id) ? { ...old, steps: [...old.steps, step].sort((a, b) => a.ordinal - b.ordinal) } : old,
  );
}

// ---------------------------------------------------------------------------- audio overviews

export function useAudioOverviews(wid: string) {
  return useQuery({
    queryKey: studioKeys.audios(wid),
    queryFn: async () => unwrap(await api.GET("/v1/workspaces/{workspace_id}/audio-overviews", { params: ws(wid) })),
  });
}

export function useAudioOverview(wid: string, id: string) {
  return useQuery({
    queryKey: studioKeys.audio(wid, id),
    queryFn: async () =>
      unwrap(
        await api.GET("/v1/workspaces/{workspace_id}/audio-overviews/{overview_id}", {
          params: { path: { workspace_id: wid, overview_id: id } },
        }),
      ),
    refetchInterval: (q) => (q.state.data && isActive(q.state.data.status) ? 15_000 : false),
    // The audio link is presigned for a few minutes; don't refetch it from under the player.
    staleTime: 5 * 60_000,
  });
}

export function useCreateAudio(wid: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: Schemas["AudioCreate"]) =>
      unwrap(await api.POST("/v1/workspaces/{workspace_id}/audio-overviews", { params: ws(wid), body })),
    onSuccess: (row) => qc.setQueryData<AudioOverview[]>(studioKeys.audios(wid), (old) => [row, ...(old ?? [])]),
  });
}

export function useDeleteAudio(wid: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      unwrap(
        await api.DELETE("/v1/workspaces/{workspace_id}/audio-overviews/{overview_id}", {
          params: { path: { workspace_id: wid, overview_id: id } },
        }),
      );
      return id;
    },
    onSuccess: (id) => qc.setQueryData<AudioOverview[]>(studioKeys.audios(wid), (old) => old?.filter((r) => r.id !== id)),
  });
}

// ---------------------------------------------------------------------------- study sets

export function useStudySets(wid: string) {
  return useQuery({
    queryKey: studioKeys.sets(wid),
    queryFn: async () => unwrap(await api.GET("/v1/workspaces/{workspace_id}/study-sets", { params: ws(wid) })),
  });
}

export function useStudySet(wid: string, id: string) {
  return useQuery({
    queryKey: studioKeys.set(wid, id),
    queryFn: async () =>
      unwrap(
        await api.GET("/v1/workspaces/{workspace_id}/study-sets/{set_id}", { params: { path: { workspace_id: wid, set_id: id } } }),
      ),
    refetchInterval: (q) => (q.state.data && isActive(q.state.data.status) ? 15_000 : false),
  });
}

export function useCreateStudySet(wid: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: Schemas["StudyCreate"]) =>
      unwrap(await api.POST("/v1/workspaces/{workspace_id}/study-sets", { params: ws(wid), body })),
    onSuccess: (row) => qc.setQueryData<StudySet[]>(studioKeys.sets(wid), (old) => [row, ...(old ?? [])]),
  });
}

export function useStudyActions(wid: string) {
  const qc = useQueryClient();
  const path = (id: string) => ({ params: { path: { workspace_id: wid, set_id: id } } });
  const practice = useMutation({
    mutationFn: async ({ id, score }: { id: string; score: number }) =>
      unwrap(await api.POST("/v1/workspaces/{workspace_id}/study-sets/{set_id}/practice", { ...path(id), body: { score } })),
    onSuccess: (row) => {
      qc.setQueryData<StudySet[]>(studioKeys.sets(wid), (old) => old?.map((s) => (s.id === row.id ? row : s)));
      qc.setQueryData<StudyDetail>(studioKeys.set(wid, row.id), (old) => (old ? { ...old, progress: row.progress } : old));
    },
  });
  const remove = useMutation({
    mutationFn: async (id: string) => {
      unwrap(await api.DELETE("/v1/workspaces/{workspace_id}/study-sets/{set_id}", path(id)));
      return id;
    },
    onSuccess: (id) => qc.setQueryData<StudySet[]>(studioKeys.sets(wid), (old) => old?.filter((s) => s.id !== id)),
  });
  return { practice, remove };
}
