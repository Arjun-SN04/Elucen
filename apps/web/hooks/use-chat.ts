"use client";

import { openStream, StreamError, type AnswerEvent, type Citation } from "@elucen/api-client";
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type InfiniteData,
} from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";

import { api, API_URL, ApiError, getApiToken, unwrap, type Schemas } from "@/lib/api";

export type Conversation = Schemas["ConversationOut"];
export type ConversationDetail = Schemas["ConversationDetail"];
export type Message = Schemas["MessageOut"];
type ConversationPage = Schemas["Page_ConversationOut_"];

export const chatKeys = {
  list: (wid: string) => ["workspaces", wid, "conversations"] as const,
  search: (wid: string, q: string) => ["workspaces", wid, "conversations", "search", q] as const,
  detail: (wid: string, cid: string) => ["workspaces", wid, "conversations", cid] as const,
};

/** The caller's conversations; with `q`, only those whose title or messages match. */
export function useConversations(workspaceId: string, q = "") {
  const query = q.trim();
  return useInfiniteQuery({
    queryKey: query ? chatKeys.search(workspaceId, query) : chatKeys.list(workspaceId),
    initialPageParam: undefined as string | undefined,
    placeholderData: keepPreviousData,
    queryFn: async ({ pageParam }) =>
      unwrap(
        await api.GET("/v1/workspaces/{workspace_id}/conversations", {
          params: {
            path: { workspace_id: workspaceId },
            query: { limit: 30, cursor: pageParam, ...(query ? { q: query } : {}) },
          },
        }),
      ),
    getNextPageParam: (last) => last.next_cursor ?? undefined,
  });
}

export function useConversation(workspaceId: string, conversationId: string) {
  return useQuery({
    queryKey: chatKeys.detail(workspaceId, conversationId),
    queryFn: async () =>
      unwrap(
        await api.GET("/v1/workspaces/{workspace_id}/conversations/{conversation_id}", {
          params: { path: { workspace_id: workspaceId, conversation_id: conversationId } },
        }),
      ),
    retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 2,
  });
}

export function useCreateConversation(workspaceId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: Schemas["ConversationCreate"]) =>
      unwrap(
        await api.POST("/v1/workspaces/{workspace_id}/conversations", {
          params: { path: { workspace_id: workspaceId } },
          body,
        }),
      ),
    onSuccess: (conversation) => {
      qc.setQueryData<ConversationDetail>(chatKeys.detail(workspaceId, conversation.id), {
        ...conversation,
        messages: [],
      });
      void qc.invalidateQueries({ queryKey: chatKeys.list(workspaceId) });
    },
  });
}

export function useUpdateConversation(workspaceId: string, conversationId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: Schemas["ConversationUpdate"]) =>
      unwrap(
        await api.PATCH("/v1/workspaces/{workspace_id}/conversations/{conversation_id}", {
          params: { path: { workspace_id: workspaceId, conversation_id: conversationId } },
          body,
        }),
      ),
    onSuccess: (conversation) => {
      qc.setQueryData<ConversationDetail>(chatKeys.detail(workspaceId, conversationId), (old) =>
        old ? { ...old, ...conversation } : old,
      );
      qc.setQueryData<InfiniteData<ConversationPage>>(chatKeys.list(workspaceId), (data) =>
        data
          ? {
              ...data,
              pages: data.pages.map((p) => ({
                ...p,
                items: p.items.map((c) => (c.id === conversation.id ? conversation : c)),
              })),
            }
          : data,
      );
    },
  });
}

export function useDeleteConversation(workspaceId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (conversationId: string) => {
      const result = await api.DELETE("/v1/workspaces/{workspace_id}/conversations/{conversation_id}", {
        params: { path: { workspace_id: workspaceId, conversation_id: conversationId } },
      });
      if (!result.response.ok) unwrap(result);
      return conversationId;
    },
    onSuccess: (conversationId) => {
      qc.setQueryData<InfiniteData<ConversationPage>>(chatKeys.list(workspaceId), (data) =>
        data
          ? { ...data, pages: data.pages.map((p) => ({ ...p, items: p.items.filter((c) => c.id !== conversationId) })) }
          : data,
      );
      qc.removeQueries({ queryKey: chatKeys.detail(workspaceId, conversationId) });
    },
  });
}

export function useMessageFeedback(workspaceId: string, conversationId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ messageId, feedback }: { messageId: string; feedback: "up" | "down" | null }) =>
      unwrap(
        await api.POST("/v1/workspaces/{workspace_id}/messages/{message_id}/feedback", {
          params: { path: { workspace_id: workspaceId, message_id: messageId } },
          body: { feedback },
        }),
      ),
    onSuccess: (message) => {
      qc.setQueryData<ConversationDetail>(chatKeys.detail(workspaceId, conversationId), (old) =>
        old ? { ...old, messages: old.messages.map((m) => (m.id === message.id ? message : m)) } : old,
      );
    },
  });
}

export interface PendingAnswer {
  /** The question being answered (null when regenerating the last answer). */
  question: string | null;
  /** Whether this answer also searches the web. */
  webSearch: boolean;
  /** What the server is doing right now, for the progress line. */
  stage: "searching" | "web" | "writing";
  passages?: number;
  webPages?: number | null;
  suggestions: string[];
  text: string;
  candidates: Citation[];
  citations: Citation[] | null;
  status: "searching" | "streaming" | "done" | "error";
  error?: string;
}

/**
 * Sends a question (or regenerates the last answer) and follows the answer stream.
 * The pending answer is shown until the saved conversation has been refetched.
 */
export function useAnswerStream(workspaceId: string, conversationId: string) {
  const qc = useQueryClient();
  const [pending, setPending] = useState<PendingAnswer | null>(null);
  const controllerRef = useRef<AbortController | null>(null);

  useEffect(() => () => controllerRef.current?.abort(), []);
  useEffect(() => {
    controllerRef.current?.abort();
    setPending(null);
  }, [conversationId]);

  const run = useCallback(
    async (content: string | null, webSearch: boolean) => {
      controllerRef.current?.abort();
      const controller = new AbortController();
      controllerRef.current = controller;
      setPending({
        question: content,
        webSearch,
        stage: "searching",
        suggestions: [],
        text: "",
        candidates: [],
        citations: null,
        status: "searching",
      });
      const path =
        content === null
          ? `/v1/workspaces/${workspaceId}/conversations/${conversationId}/regenerate`
          : `/v1/workspaces/${workspaceId}/conversations/${conversationId}/messages`;
      let finished = false;
      // Tokens arrive faster than the screen refreshes: buffer them and render once per frame.
      let buffered = "";
      let frame = 0;
      const flush = () => {
        frame = 0;
        if (!buffered) return;
        const text = buffered;
        buffered = "";
        setPending((p) => p && { ...p, text: p.text + text, status: "streaming" });
      };
      const detailKey = chatKeys.detail(workspaceId, conversationId);
      try {
        const token = await getApiToken();
        const stream = openStream<AnswerEvent>({
          baseUrl: API_URL,
          path,
          method: "POST",
          body: content === null ? { web_search: webSearch } : { content, web_search: webSearch },
          token,
          signal: controller.signal,
        });
        for await (const message of stream) {
          if (message.event !== "token" && buffered) {
            cancelAnimationFrame(frame);
            flush();
          }
          switch (message.event) {
            case "status":
              setPending(
                (p) =>
                  p && {
                    ...p,
                    stage: message.data.stage,
                    passages: message.data.passages ?? p.passages,
                    webPages: message.data.web_pages ?? p.webPages,
                  },
              );
              break;
            case "suggestions": {
              // They arrive after `done`, for the answer that's already saved.
              const { questions, message_id } = message.data;
              qc.setQueryData<ConversationDetail>(detailKey, (old) =>
                old
                  ? {
                      ...old,
                      messages: old.messages.map((m) => (m.id === message_id ? { ...m, suggestions: questions } : m)),
                    }
                  : old,
              );
              break;
            }
            case "retrieval":
              setPending((p) => p && { ...p, candidates: message.data.candidates, status: "streaming" });
              break;
            case "token":
              buffered += message.data.text;
              if (!frame) frame = requestAnimationFrame(flush);
              break;
            case "citations":
              setPending((p) => p && { ...p, citations: message.data.citations });
              break;
            case "done":
              finished = true;
              setPending((p) => p && { ...p, status: "done" });
              // The answer is saved: show the saved copy and free the composer right away.
              await qc.invalidateQueries({ queryKey: detailKey });
              if (!controller.signal.aborted) setPending((p) => (p && p.status === "done" ? null : p));
              void qc.invalidateQueries({ queryKey: chatKeys.list(workspaceId) });
              break;
            case "error":
              finished = true;
              setPending((p) => p && { ...p, status: "error", error: message.data.message });
              break;
          }
        }
        if (!finished) {
          setPending((p) => p && { ...p, status: "error", error: "The connection was interrupted. Try regenerating." });
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        const message =
          error instanceof StreamError ? error.message : "Couldn't reach the server. Check your connection.";
        setPending((p) => p && { ...p, status: "error", error: message });
      } finally {
        cancelAnimationFrame(frame);
        if (!controller.signal.aborted) {
          await qc.invalidateQueries({ queryKey: chatKeys.detail(workspaceId, conversationId) });
          void qc.invalidateQueries({ queryKey: chatKeys.list(workspaceId) });
          setPending((p) => (p && p.status === "done" ? null : p));
        }
      }
    },
    [qc, workspaceId, conversationId],
  );

  const stop = useCallback(() => {
    controllerRef.current?.abort();
    setPending(null);
    void qc.invalidateQueries({ queryKey: chatKeys.detail(workspaceId, conversationId) });
  }, [qc, workspaceId, conversationId]);

  return {
    pending,
    busy: pending?.status === "searching" || pending?.status === "streaming",
    send: (content: string, webSearch = false) => run(content, webSearch),
    regenerate: (webSearch = false) => run(null, webSearch),
    dismissError: () => setPending(null),
    stop,
  };
}


/** The progress line shown while an answer is being prepared. */
export function pendingStatusText(
  p: Pick<PendingAnswer, "stage" | "webSearch" | "passages" | "webPages">,
  general = false,
): string {
  const found = (n: number | undefined, one: string, many: string) =>
    n === undefined ? "" : `${n === 0 ? "No" : n} ${n === 1 ? one : many}`;
  switch (p.stage) {
    case "searching":
      if (general) return p.webSearch ? "Searching the web…" : "Thinking…";
      return p.webSearch ? "Searching your sources and the web…" : "Searching your sources…";
    case "web":
      return `${found(p.passages, "passage", "passages")} found. Reading the web…`.trim();
    case "writing": {
      if (general && p.webPages == null) return "Writing the answer…";
      const parts = [found(p.passages, "passage", "passages")];
      if (p.webPages != null) parts.push(found(p.webPages, "web page", "web pages"));
      return `${parts.filter(Boolean).join(" and ")} found. Writing the answer…`;
    }
  }
}
