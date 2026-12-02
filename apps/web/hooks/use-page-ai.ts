"use client";

import { openStream, StreamError, type Citation, type RawEvent } from "@elucen/api-client";
import { useCallback, useEffect, useRef, useState } from "react";

import { API_URL, getApiToken } from "@/lib/api";

export type PageAiKind = "write" | "draft" | "ask";

export interface PageAiResult {
  text: string;
  citations: Citation[];
  status: "running" | "done" | "error";
  error?: string;
}

/** Stream one page AI request (write, draft or ask) and expose its text as it arrives. */
export function usePageAi(workspaceId: string, pageId: string) {
  const [result, setResult] = useState<PageAiResult | null>(null);
  const controller = useRef<AbortController | null>(null);

  useEffect(() => () => controller.current?.abort(), []);

  const run = useCallback(
    async (kind: PageAiKind, body: Record<string, unknown>): Promise<PageAiResult> => {
      controller.current?.abort();
      const ctrl = new AbortController();
      controller.current = ctrl;
      let state: PageAiResult = { text: "", citations: [], status: "running" };
      setResult(state);
      let buffered = "";
      let frame = 0;
      const flush = () => {
        frame = 0;
        if (!buffered) return;
        state = { ...state, text: state.text + buffered };
        buffered = "";
        setResult(state);
      };
      try {
        const stream = openStream<RawEvent & { data: Record<string, unknown> }>({
          baseUrl: API_URL,
          path: `/v1/workspaces/${workspaceId}/pages/${pageId}/ai/${kind}`,
          method: "POST",
          body,
          token: await getApiToken(),
          signal: ctrl.signal,
        });
        for await (const message of stream) {
          if (message.event === "token") {
            buffered += String(message.data.text ?? "");
            if (!frame) frame = requestAnimationFrame(flush);
            continue;
          }
          cancelAnimationFrame(frame);
          flush();
          if (message.event === "citations") state = { ...state, citations: message.data.citations as Citation[] };
          else if (message.event === "done") state = { ...state, text: String(message.data.text ?? state.text), status: "done" };
          else if (message.event === "error") state = { ...state, status: "error", error: String(message.data.message ?? "") };
          setResult(state);
        }
        if (state.status === "running") state = { ...state, status: "error", error: "The connection was interrupted." };
      } catch (error) {
        if (ctrl.signal.aborted) return state;
        state = {
          ...state,
          status: "error",
          error: error instanceof StreamError ? error.message : "Couldn't reach the server. Check your connection.",
        };
      }
      cancelAnimationFrame(frame);
      setResult(state);
      return state;
    },
    [workspaceId, pageId],
  );

  const reset = useCallback(() => {
    controller.current?.abort();
    setResult(null);
  }, []);

  return { result, run, reset };
}

/** Draft text with "[n]" markers -> Markdown with superscript-style markers and a Sources list. */
export function draftToMarkdown(text: string, citations: Citation[]): string {
  if (!citations.length) return text;
  const used = new Set(citations.map((c) => c.marker));
  const body = text.replace(/\[(\d{1,3})\]/g, (m, n: string) => (used.has(Number(n)) ? `[${n}]` : ""));
  const lines = citations.map((c) => {
    const loc = c.url ?? locationText(c.locator);
    return `${c.marker}. ${c.source_title}${loc ? ` (${loc})` : ""}`;
  });
  return `${body}\n\n**Sources**\n\n${lines.join("\n")}`;
}

function locationText(locator: unknown): string {
  const l = (locator ?? {}) as Record<string, unknown>;
  if (typeof l.page === "number") return typeof l.page_end === "number" && l.page_end !== l.page ? `pp. ${l.page}–${l.page_end}` : `p. ${l.page}`;
  if (Array.isArray(l.heading_path) && l.heading_path.length) return l.heading_path.join(" › ");
  return "";
}
