import { create } from "zustand";
import { persist } from "zustand/middleware";

export interface RecentItem {
  type: "page" | "source" | "chat";
  id: string;
  title: string;
  /** Page icon name or source type. */
  icon?: string | null;
}

const MAX = 8;

interface RecentsState {
  byWorkspace: Record<string, RecentItem[]>;
  visit: (workspaceId: string, item: RecentItem) => void;
}

/** Recently opened pages, sources and chats, per workspace (kept in this browser). */
export const useRecentsStore = create<RecentsState>()(
  persist(
    (set) => ({
      byWorkspace: {},
      visit: (workspaceId, item) =>
        set((s) => {
          const list = (s.byWorkspace[workspaceId] ?? []).filter((r) => !(r.type === item.type && r.id === item.id));
          return { byWorkspace: { ...s.byWorkspace, [workspaceId]: [item, ...list].slice(0, MAX) } };
        }),
    }),
    { name: "elucen-recents" },
  ),
);
