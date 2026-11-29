import createClient, { type Client, type Middleware } from "openapi-fetch";

import type { components, operations, paths } from "./schema";

export type { components, operations, paths };
export type Schemas = components["schemas"];

export type ApiClient = Client<paths>;

export interface ApiClientOptions {
  baseUrl: string;
  /** Returns a bearer token, or null when signed out. */
  getToken?: () => Promise<string | null>;
  /** Called when the API rejects the token (401), e.g. to drop a cached token. */
  onUnauthorized?: () => void;
  fetch?: typeof globalThis.fetch;
}

export function createApiClient(options: ApiClientOptions): ApiClient {
  const client = createClient<paths>({
    baseUrl: `${options.baseUrl.replace(/\/$/, "")}`,
    fetch: options.fetch,
  });
  const auth: Middleware = {
    async onRequest({ request }) {
      const token = options.getToken ? await options.getToken() : null;
      if (token) request.headers.set("Authorization", `Bearer ${token}`);
      return request;
    },
    onResponse({ response }) {
      if (response.status === 401) options.onUnauthorized?.();
      return response;
    },
  };
  client.use(auth);
  return client;
}

/** The API's error body: `{ error: { code, message, details } }`. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "ApiError";
  }
}

function isErrorBody(
  value: unknown,
): value is { error: { code: string; message: string; details?: Record<string, unknown> } } {
  if (typeof value !== "object" || value === null || !("error" in value)) return false;
  const err = (value as { error: unknown }).error;
  return typeof err === "object" && err !== null && "code" in err && "message" in err;
}

/** Unwrap an openapi-fetch result, throwing `ApiError` on failure. */
export function unwrap<T>(result: { data?: T; error?: unknown; response: Response }): T {
  if (result.error !== undefined || !result.response.ok) {
    const body = result.error;
    if (isErrorBody(body)) {
      throw new ApiError(result.response.status, body.error.code, body.error.message, body.error.details ?? {});
    }
    throw new ApiError(result.response.status, "unknown_error", "Something went wrong. Please try again.");
  }
  return result.data as T;
}

export { openStream, parseEventStream, StreamError } from "./sse";
export type { AnswerEvent, Citation, RawEvent, StreamOptions, WorkspaceEvent } from "./sse";
