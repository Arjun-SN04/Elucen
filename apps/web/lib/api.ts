"use client";

import { createApiClient } from "@elucen/api-client";

export { ApiError, unwrap } from "@elucen/api-client";
export type { Schemas } from "@elucen/api-client";

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";
const REFRESH_MARGIN_MS = 60_000;

let cached: { token: string; expiresAt: number } | null = null;
let inflight: Promise<string | null> | null = null;

function expiryOf(token: string): number {
  try {
    const payload = JSON.parse(atob(token.split(".")[1]!.replace(/-/g, "+").replace(/_/g, "/"))) as {
      exp?: number;
    };
    return (payload.exp ?? 0) * 1000;
  } catch {
    return 0;
  }
}

async function fetchToken(): Promise<string | null> {
  const resp = await fetch("/api/auth/token", { credentials: "include", cache: "no-store" });
  if (!resp.ok) return null;
  const body = (await resp.json()) as { token?: string };
  if (!body.token) return null;
  cached = { token: body.token, expiresAt: expiryOf(body.token) };
  return body.token;
}

/** Short-lived JWT for the API, cached in memory and refreshed before expiry. */
export async function getApiToken(): Promise<string | null> {
  if (cached && cached.expiresAt - REFRESH_MARGIN_MS > Date.now()) return cached.token;
  inflight ??= fetchToken().finally(() => {
    inflight = null;
  });
  return inflight;
}

export function clearApiToken(): void {
  cached = null;
}

export const api = createApiClient({
  baseUrl: API_URL,
  getToken: getApiToken,
  onUnauthorized: clearApiToken,
});
