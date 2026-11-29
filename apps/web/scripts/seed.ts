/**
 * Seed local development data: a verified demo user, their workspace and a few sample sources.
 *
 * Usage (stack running: Postgres, API, worker, MinIO): `make seed`, or `pnpm --filter web seed`.
 * Idempotent: re-running reuses the existing user and workspace and skips existing samples.
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import { auth } from "../lib/auth";

const DEMO = {
  name: "Demo User",
  email: process.env.SEED_EMAIL ?? "demo@elucen.local",
  password: process.env.SEED_PASSWORD ?? "elucen-demo-password",
};
const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

async function ensureUser() {
  const ctx = await auth.$context;
  const existing = await ctx.internalAdapter.findUserByEmail(DEMO.email);
  if (existing) return existing.user;
  const { user } = await auth.api.signUpEmail({ body: DEMO });
  return user;
}

async function main() {
  const ctx = await auth.$context;
  const user = await ensureUser();
  if (!user.emailVerified) await ctx.internalAdapter.updateUser(user.id, { emailVerified: true });

  // Same claims the browser's JWT carries (see lib/auth.ts definePayload).
  const { token } = await auth.api.signJWT({
    body: {
      payload: {
        sub: user.id,
        email: user.email,
        name: user.name,
        image: null,
        email_verified: true,
        iat: Math.floor(Date.now() / 1000),
      },
    },
  });
  const resp = await fetch(`${API_URL}/v1/me`, { headers: { Authorization: `Bearer ${token}` } });
  if (!resp.ok) throw new Error(`API /v1/me failed (${resp.status}): ${await resp.text()}`);
  const me = (await resp.json()) as { default_workspace_id: string };
  const added = await seedSources(me.default_workspace_id, token);

  console.log("Seeded demo data:");
  console.log(`  email:     ${DEMO.email}`);
  console.log(`  password:  ${DEMO.password}`);
  console.log(`  workspace: /w/${me.default_workspace_id}`);
  console.log(`  sources:   ${added ? `${added} added (processing in the worker)` : "already present"}`);
  process.exit(0);
}

async function api<T>(token: string, method: string, url: string, body?: unknown): Promise<T> {
  const response = await fetch(`${API_URL}${url}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) throw new Error(`API ${method} ${url} failed (${response.status}): ${await response.text()}`);
  return (await response.json()) as T;
}

/** Upload the Markdown files in scripts/samples/ unless a source with that filename exists. */
async function seedSources(workspaceId: string, token: string): Promise<number> {
  const base = `/v1/workspaces/${workspaceId}/sources`;
  const existing = await api<{ items: { metadata: { filename?: string } }[] }>(token, "GET", `${base}?limit=100`);
  const present = new Set(existing.items.map((s) => s.metadata.filename));
  const dir = path.join(__dirname, "samples");
  let added = 0;
  for (const filename of (await readdir(dir)).filter((f) => f.endsWith(".md")).sort()) {
    if (present.has(filename)) continue;
    const data = await readFile(path.join(dir, filename));
    const ticket = await api<{ upload_url: string; storage_key: string; headers: Record<string, string> }>(
      token,
      "POST",
      `${base}/upload-url`,
      { filename, size_bytes: data.byteLength },
    );
    const put = await fetch(ticket.upload_url, { method: "PUT", headers: ticket.headers, body: data });
    if (!put.ok) throw new Error(`Upload of ${filename} failed (${put.status})`);
    const title = /^#\s+(.+)$/m.exec(data.toString("utf8"))?.[1]?.trim();
    await api(token, "POST", base, { kind: "file", storage_key: ticket.storage_key, filename, title });
    added += 1;
  }
  return added;
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
