"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";

interface WorkspaceUiState {
  lastWorkspaceId: string | null;
  setLastWorkspaceId: (id: string | null) => void;
}

/** Remembers the last opened workspace so `/` reopens it. */
export const useWorkspaceStore = create<WorkspaceUiState>()(
  persist(
    (set) => ({
      lastWorkspaceId: null,
      setLastWorkspaceId: (id) => set({ lastWorkspaceId: id }),
    }),
    { name: "elucen.workspace" },
  ),
);
