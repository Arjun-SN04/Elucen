import { create } from "zustand";
import { persist } from "zustand/middleware";

interface ChatModeState {
  /** Whether new chats answer from the workspace's sources (true) or as general chat (false). */
  useSources: Record<string, boolean>;
  setUseSources: (workspaceId: string, value: boolean) => void;
}

export const useChatModeStore = create<ChatModeState>()(
  persist(
    (set) => ({
      useSources: {},
      setUseSources: (workspaceId, value) => set((s) => ({ useSources: { ...s.useSources, [workspaceId]: value } })),
    }),
    { name: "elucen-chat-mode" },
  ),
);
