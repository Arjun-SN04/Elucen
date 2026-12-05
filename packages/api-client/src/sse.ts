/**
 * Server-sent events over fetch. The browser's EventSource can't send an Authorization
 * header or a POST body, so streams are read with fetch and parsed here.
 */

import type { components } from "./schema";

export type Citation = components["schemas"]["Citation"];

/** Events streamed by `POST .../conversations/{id}/messages` and `.../regenerate`. */
export type AnswerEvent =
  | {
      event: "status";
      data: { stage: "searching" | "web" | "writing"; web?: boolean; passages?: number; web_pages?: number | null };
    }
  | { event: "suggestions"; data: { questions: string[]; message_id: string } }
  | { event: "retrieval"; data: { query: string; candidates: Citation[]; web_search?: boolean; general?: boolean } }
  | { event: "token"; data: { text: string } }
  | { event: "citations"; data: { citations: Citation[] } }
  | { event: "done"; data: { message_id: string; model: string; tokens_in: number; tokens_out: number } }
  | { event: "error"; data: { message: string; code?: string } };

/** Events streamed by `GET /workspaces/{id}/events`. */
export type WorkspaceEvent =
  | { event: "ready"; data: { workspace_id: string } }
  | {
      event: "source";
      data: {
        type: "source";
        source_id: string;
        status: components["schemas"]["SourceStatus"];
        progress: number;
        message: string;
        title?: string;
        chunk_count?: number;
      };
    }
  | {
      event: "database";
      data: {
        type: "database";
        database_id: string;
        property_id: string;
        status: "running" | "done" | "failed";
        done: number;
        failed: number;
        total: number;
        row_id?: string;
        value?: string | null;
      };
    }
  | {
      event: "agent";
      data: {
        type: "agent";
        run_id: string;
        status: components["schemas"]["RunOut"]["status"];
        tokens?: number;
        error?: string | null;
        result_page_id?: string | null;
        step?: components["schemas"]["StepOut"];
      };
    }
  | {
      event: "studio";
      data: { type: "studio"; kind: "audio" | "study"; id: string; status: string };
    }
  | {
      event: "eval";
      data: { type: "eval"; run_id: string; set_id: string; status: string; cases_done: number };
    };

export interface RawEvent {
  event: string;
  data: unknown;
}

/** Parse an SSE byte stream into events. Comments (keep-alives) are skipped. */
export async function* parseEventStream(body: ReadableStream<Uint8Array>): AsyncGenerator<RawEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n?/g, "\n");
      let boundary = buffer.indexOf("\n\n");
      while (boundary !== -1) {
        const block = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        const parsed = parseBlock(block);
        if (parsed) yield parsed;
        boundary = buffer.indexOf("\n\n");
      }
    }
    const last = parseBlock(buffer);
    if (last) yield last;
  } finally {
    reader.releaseLock();
  }
}

function parseBlock(block: string): RawEvent | null {
  let event = "message";
  const data: string[] = [];
  for (const line of block.split("\n")) {
    if (line.startsWith("event:")) event = line.slice(6).trim();
    else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
  }
  if (data.length === 0) return null;
  const text = data.join("\n");
  try {
    return { event, data: JSON.parse(text) as unknown };
  } catch {
    return { event, data: text };
  }
}

export interface StreamOptions {
  baseUrl: string;
  path: string;
  method?: "GET" | "POST";
  body?: unknown;
  token: string | null;
  signal?: AbortSignal;
  fetch?: typeof globalThis.fetch;
}

export class StreamError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "StreamError";
  }
}

/**
 * Open an SSE stream. Errors before the stream starts (auth, validation, rate limits) come
 * back as normal JSON error responses and are thrown as `StreamError`.
 */
export async function* openStream<E extends RawEvent>(options: StreamOptions): AsyncGenerator<E> {
  const doFetch = options.fetch ?? globalThis.fetch;
  const headers: Record<string, string> = { Accept: "text/event-stream" };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  const response = await doFetch(`${options.baseUrl.replace(/\/$/, "")}${options.path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    signal: options.signal,
    cache: "no-store",
  });
  if (!response.ok || !response.body) {
    let code = "unknown_error";
    let message = "Something went wrong. Please try again.";
    try {
      const body = (await response.json()) as { error?: { code?: string; message?: string } };
      code = body.error?.code ?? code;
      message = body.error?.message ?? message;
    } catch {
      // not a JSON error body
    }
    throw new StreamError(response.status, code, message);
  }
  for await (const event of parseEventStream(response.body)) {
    yield event as E;
  }
}
