import { create } from "zustand";
import { persist } from "zustand/middleware";

interface WebSearchState {
  /** Whether "Search the web" is switched on, per workspace (remembered across visits). */
  enabled: Record<string, boolean>;
  setEnabled: (workspaceId: string, value: boolean) => void;
}

export const useWebSearchStore = create<WebSearchState>()(
  persist(
    (set) => ({
      enabled: {},
      setEnabled: (workspaceId, value) => set((s) => ({ enabled: { ...s.enabled, [workspaceId]: value } })),
    }),
    { name: "elucen-web-search" },
  ),
);
