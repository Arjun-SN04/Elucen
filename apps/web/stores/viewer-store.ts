import { create } from "zustand";

import type { Locator } from "@/lib/locator";

export interface ViewerTarget {
  sourceId: string;
  title: string;
  type: string;
  locator: Locator;
  /** Text to highlight (a citation's snippet). */
  quote?: string;
}

interface ViewerState {
  target: ViewerTarget | null;
  /** Incremented on every open, so re-opening the same citation scrolls again. */
  nonce: number;
  open: (target: ViewerTarget) => void;
  close: () => void;
}

/** The source viewer side panel (opened from citations). */
export const useViewerStore = create<ViewerState>((set) => ({
  target: null,
  nonce: 0,
  open: (target) => set((s) => ({ target, nonce: s.nonce + 1 })),
  close: () => set({ target: null }),
}));
