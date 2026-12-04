/** Calls to the API's internal collab endpoints. Access rules and persistence live in the API. */
import type { JSONContent } from "@elucen/editor-schema";

export interface CollabUser {
  id: string;
  name: string | null;
  email: string;
  image: string | null;
}

export interface Access {
  page_id: string;
  workspace_id: string;
  read_only: boolean;
  user: CollabUser;
}

export interface StoredState {
  yjs_state: string | null;
  doc: JSONContent;
}

export interface CollabApi {
  authorize(token: string, pageId: string): Promise<Access>;
  load(pageId: string): Promise<StoredState>;
  save(pageId: string, state: { yjs_state: string; doc: JSONContent; user_id: string }): Promise<void>;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export function httpApi(baseUrl: string, secret: string, timeoutMs = 10_000): CollabApi {
  const root = `${baseUrl.replace(/\/$/, "")}/v1/internal/collab`;
  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const resp = await fetch(`${root}${path}`, {
      method,
      headers: { "Content-Type": "application/json", "X-Collab-Secret": secret },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!resp.ok) {
      let message = `${method} ${path} failed with ${resp.status}`;
      try {
        const data = (await resp.json()) as { error?: { message?: string } };
        if (data.error?.message) message = data.error.message;
      } catch {
        // Not JSON; keep the status message.
      }
      throw new ApiError(resp.status, message);
    }
    return (resp.status === 204 ? undefined : await resp.json()) as T;
  }
  return {
    authorize: (token, pageId) => call<Access>("POST", "/authorize", { token, page_id: pageId }),
    load: (pageId) => call<StoredState>("GET", `/pages/${encodeURIComponent(pageId)}/state`),
    save: (pageId, state) => call<void>("PUT", `/pages/${encodeURIComponent(pageId)}/state`, state),
  };
}
