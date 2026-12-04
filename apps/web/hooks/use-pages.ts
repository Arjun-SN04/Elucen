"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api, unwrap, type Schemas } from "@/lib/api";

export type PageItem = Schemas["PageOut"];
export type PageDetail = Schemas["PageDetailOut"];
export type PageVersion = Schemas["PageVersionOut"];
export type Favorite = Schemas["FavoriteOut"];
export type PageDoc = Record<string, unknown>;

export const pageKeys = {
  list: (wid: string) => ["workspaces", wid, "pages"] as const,
  detail: (wid: string, pid: string) => ["workspaces", wid, "pages", "detail", pid] as const,
  versions: (wid: string, pid: string) => ["workspaces", wid, "pages", "versions", pid] as const,
  trash: (wid: string) => ["workspaces", wid, "pages", "trash"] as const,
  favorites: (wid: string) => ["workspaces", wid, "favorites"] as const,
};

const wsPath = (wid: string) => ({ path: { workspace_id: wid } });
const pagePath = (wid: string, pid: string) => ({ path: { workspace_id: wid, page_id: pid } });

export interface PageNode extends PageItem {
  children: PageNode[];
}

/** Flat pages -> a sorted tree. */
export function buildTree(pages: PageItem[]): PageNode[] {
  const nodes = new Map<string, PageNode>(pages.map((p) => [p.id, { ...p, children: [] }]));
  const roots: PageNode[] = [];
  for (const node of nodes.values()) {
    const parent = node.parent_id ? nodes.get(node.parent_id) : undefined;
    (parent ? parent.children : roots).push(node);
  }
  const sort = (list: PageNode[]) => {
    list.sort((a, b) => (a.position < b.position ? -1 : a.position > b.position ? 1 : 0));
    list.forEach((n) => sort(n.children));
  };
  sort(roots);
  return roots;
}

export function usePages(workspaceId: string) {
  return useQuery({
    queryKey: pageKeys.list(workspaceId),
    queryFn: async () => unwrap(await api.GET("/v1/workspaces/{workspace_id}/pages", { params: wsPath(workspaceId) })),
  });
}

export function usePage(workspaceId: string, pageId: string) {
  return useQuery({
    queryKey: pageKeys.detail(workspaceId, pageId),
    queryFn: async () =>
      unwrap(await api.GET("/v1/workspaces/{workspace_id}/pages/{page_id}", { params: pagePath(workspaceId, pageId) })),
    // The editor owns the document once loaded; don't refetch it under the user's cursor.
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnWindowFocus: false,
  });
}

function patchList(qc: ReturnType<typeof useQueryClient>, wid: string, page: PageItem) {
  qc.setQueryData<PageItem[]>(pageKeys.list(wid), (list) => {
    if (!list) return list;
    const exists = list.some((p) => p.id === page.id);
    return exists ? list.map((p) => (p.id === page.id ? { ...p, ...page } : p)) : [...list, page];
  });
}

export function useCreatePage(workspaceId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: Schemas["PageCreate"]) =>
      unwrap(await api.POST("/v1/workspaces/{workspace_id}/pages", { params: wsPath(workspaceId), body })),
    onSuccess: (page) => {
      qc.setQueryData(pageKeys.detail(workspaceId, page.id), page);
      patchList(qc, workspaceId, page);
    },
  });
}

export function useUpdatePage(workspaceId: string, pageId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: Schemas["PageUpdate"]) =>
      unwrap(
        await api.PATCH("/v1/workspaces/{workspace_id}/pages/{page_id}", { params: pagePath(workspaceId, pageId), body }),
      ),
    onMutate: (body) => {
      // Titles and icons show in the sidebar as you type.
      const patch: Partial<Pick<PageItem, "title" | "icon" | "cover">> = {};
      if (body.title != null) patch.title = body.title;
      if ("icon" in body) patch.icon = body.icon ?? null;
      if ("cover" in body) patch.cover = body.cover ?? null;
      qc.setQueryData<PageItem[]>(pageKeys.list(workspaceId), (list) =>
        list?.map((p) => (p.id === pageId ? { ...p, ...patch } : p)),
      );
      qc.setQueryData<PageDetail>(pageKeys.detail(workspaceId, pageId), (d) => (d ? { ...d, ...patch } : d));
    },
    onSuccess: (page) => patchList(qc, workspaceId, page),
  });
}

export async function savePageContent(workspaceId: string, pageId: string, doc: PageDoc) {
  return unwrap(
    await api.PUT("/v1/workspaces/{workspace_id}/pages/{page_id}/content", {
      params: pagePath(workspaceId, pageId),
      body: { doc },
    }),
  );
}

export function useMovePage(workspaceId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ pageId, ...body }: { pageId: string } & Schemas["PageMove"]) =>
      unwrap(
        await api.POST("/v1/workspaces/{workspace_id}/pages/{page_id}/move", { params: pagePath(workspaceId, pageId), body }),
      ),
    onSuccess: (page) => patchList(qc, workspaceId, page),
    onError: () => void qc.invalidateQueries({ queryKey: pageKeys.list(workspaceId) }),
  });
}

export function useTrashPage(workspaceId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (pageId: string) => {
      const result = await api.DELETE("/v1/workspaces/{workspace_id}/pages/{page_id}", {
        params: pagePath(workspaceId, pageId),
      });
      if (!result.response.ok) unwrap(result);
      return pageId;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: pageKeys.list(workspaceId) });
      void qc.invalidateQueries({ queryKey: pageKeys.trash(workspaceId) });
    },
  });
}

export function useTrash(workspaceId: string, enabled: boolean) {
  return useQuery({
    queryKey: pageKeys.trash(workspaceId),
    enabled,
    queryFn: async () =>
      unwrap(await api.GET("/v1/workspaces/{workspace_id}/pages/trash", { params: wsPath(workspaceId) })),
  });
}

export function useRestorePage(workspaceId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (pageId: string) =>
      unwrap(
        await api.POST("/v1/workspaces/{workspace_id}/pages/{page_id}/restore", { params: pagePath(workspaceId, pageId) }),
      ),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: pageKeys.list(workspaceId) });
      void qc.invalidateQueries({ queryKey: pageKeys.trash(workspaceId) });
    },
  });
}

export function useDeletePageForever(workspaceId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (pageId: string) => {
      const result = await api.DELETE("/v1/workspaces/{workspace_id}/pages/{page_id}/forever", {
        params: pagePath(workspaceId, pageId),
      });
      if (!result.response.ok) unwrap(result);
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: pageKeys.trash(workspaceId) }),
  });
}

export function useVersions(workspaceId: string, pageId: string, enabled: boolean) {
  return useQuery({
    queryKey: pageKeys.versions(workspaceId, pageId),
    enabled,
    queryFn: async () =>
      unwrap(
        await api.GET("/v1/workspaces/{workspace_id}/pages/{page_id}/versions", { params: pagePath(workspaceId, pageId) }),
      ),
  });
}

export async function fetchVersion(workspaceId: string, pageId: string, versionId: string) {
  return unwrap(
    await api.GET("/v1/workspaces/{workspace_id}/pages/{page_id}/versions/{version_id}", {
      params: { path: { workspace_id: workspaceId, page_id: pageId, version_id: versionId } },
    }),
  );
}

/** Keep the current state as a version: on request, or just before AI output goes into the page. */
export async function savePageVersion(workspaceId: string, pageId: string, reason: "manual" | "ai_edit" = "manual") {
  return unwrap(
    await api.POST("/v1/workspaces/{workspace_id}/pages/{page_id}/versions", {
      params: { ...pagePath(workspaceId, pageId), query: { reason } },
    }),
  );
}

export function useSaveVersion(workspaceId: string, pageId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => savePageVersion(workspaceId, pageId),
    onSuccess: () => void qc.invalidateQueries({ queryKey: pageKeys.versions(workspaceId, pageId) }),
  });
}

export function useRestoreVersion(workspaceId: string, pageId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (versionId: string) =>
      unwrap(
        await api.POST("/v1/workspaces/{workspace_id}/pages/{page_id}/versions/{version_id}/restore", {
          params: { path: { workspace_id: workspaceId, page_id: pageId, version_id: versionId } },
        }),
      ),
    onSuccess: (page) => {
      qc.setQueryData(pageKeys.detail(workspaceId, pageId), page);
      patchList(qc, workspaceId, page);
      void qc.invalidateQueries({ queryKey: pageKeys.versions(workspaceId, pageId) });
    },
  });
}

export function useSetSharing(workspaceId: string, pageId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (visibility: Schemas["PageSharingIn"]["visibility"]) =>
      unwrap(
        await api.PUT("/v1/workspaces/{workspace_id}/pages/{page_id}/sharing", {
          params: pagePath(workspaceId, pageId),
          body: { visibility },
        }),
      ),
    onSuccess: (sharing) => {
      qc.setQueryData<PageDetail>(pageKeys.detail(workspaceId, pageId), (d) => (d ? { ...d, ...sharing } : d));
      qc.setQueryData<PageItem[]>(pageKeys.list(workspaceId), (list) =>
        list?.map((p) => (p.id === pageId ? { ...p, visibility: sharing.visibility } : p)),
      );
    },
  });
}

export function useRotateShareLink(workspaceId: string, pageId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () =>
      unwrap(
        await api.POST("/v1/workspaces/{workspace_id}/pages/{page_id}/sharing/rotate", {
          params: pagePath(workspaceId, pageId),
        }),
      ),
    onSuccess: (sharing) =>
      qc.setQueryData<PageDetail>(pageKeys.detail(workspaceId, pageId), (d) => (d ? { ...d, ...sharing } : d)),
  });
}

export function useFavorites(workspaceId: string) {
  return useQuery({
    queryKey: pageKeys.favorites(workspaceId),
    queryFn: async () => unwrap(await api.GET("/v1/workspaces/{workspace_id}/favorites", { params: wsPath(workspaceId) })),
  });
}

export function useToggleFavorite(workspaceId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ type, id, on }: { type: "page" | "source"; id: string; on: boolean }) => {
      const params = { path: { workspace_id: workspaceId, target_type: type, target_id: id } };
      const result = on
        ? await api.PUT("/v1/workspaces/{workspace_id}/favorites/{target_type}/{target_id}", { params })
        : await api.DELETE("/v1/workspaces/{workspace_id}/favorites/{target_type}/{target_id}", { params });
      if (!result.response.ok) unwrap(result);
    },
    onMutate: ({ type, id, on }) => {
      qc.setQueryData<Favorite[]>(pageKeys.favorites(workspaceId), (list = []) =>
        on
          ? [...list.filter((f) => f.target_id !== id), { target_type: type, target_id: id, created_at: new Date().toISOString() }]
          : list.filter((f) => !(f.target_type === type && f.target_id === id)),
      );
    },
    onError: () => void qc.invalidateQueries({ queryKey: pageKeys.favorites(workspaceId) }),
  });
}

/** Upload an image for a page and return its storage key. */
export async function uploadPageAsset(workspaceId: string, file: File): Promise<string> {
  const type = file.type as Schemas["AssetUploadIn"]["content_type"];
  const ticket = unwrap(
    await api.POST("/v1/workspaces/{workspace_id}/page-assets/upload-url", {
      params: wsPath(workspaceId),
      body: { filename: file.name, content_type: type, size_bytes: file.size },
    }),
  );
  const put = await fetch(ticket.upload_url, { method: "PUT", headers: { "Content-Type": type }, body: file });
  if (!put.ok) throw new Error("The image upload failed. Please try again.");
  return ticket.key;
}

const assetUrls = new Map<string, { url: string; expires: number }>();

/** A short-lived URL for a page image (cached for a few minutes). */
export async function pageAssetUrl(workspaceId: string, key: string): Promise<string> {
  const cached = assetUrls.get(key);
  if (cached && cached.expires > Date.now()) return cached.url;
  const { url } = unwrap(
    await api.GET("/v1/workspaces/{workspace_id}/page-assets/url", {
      params: { path: { workspace_id: workspaceId }, query: { key } },
    }),
  );
  assetUrls.set(key, { url, expires: Date.now() + 10 * 60 * 1000 });
  return url;
}
