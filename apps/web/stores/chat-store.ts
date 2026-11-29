import { create } from "zustand";

interface ChatState {
  /** A question typed on the new-chat screen, sent once the conversation page opens. */
  pendingQuestion: { conversationId: string; content: string } | null;
  setPendingQuestion: (value: { conversationId: string; content: string } | null) => void;
  /** Read without clearing: in development React runs effects twice, and the first request is aborted. */
  peekPendingQuestion: (conversationId: string) => string | null;
  clearPendingQuestion: (conversationId: string) => void;
}

export const useChatStore = create<ChatState>((set, get) => ({
  pendingQuestion: null,
  setPendingQuestion: (value) => set({ pendingQuestion: value }),
  peekPendingQuestion: (conversationId) => {
    const pending = get().pendingQuestion;
    return pending && pending.conversationId === conversationId ? pending.content : null;
  },
  clearPendingQuestion: (conversationId) => {
    if (get().pendingQuestion?.conversationId === conversationId) set({ pendingQuestion: null });
  },
}));
