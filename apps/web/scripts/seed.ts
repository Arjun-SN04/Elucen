/**
 * Seed local development data: a verified demo user and their workspace.
 *
 * Usage (stack running: Postgres + API): `make seed`, or `pnpm --filter web seed`.
 * Idempotent: re-running reuses the existing user and workspace.
 */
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

  console.log("Seeded demo data:");
  console.log(`  email:     ${DEMO.email}`);
  console.log(`  password:  ${DEMO.password}`);
  console.log(`  workspace: /w/${me.default_workspace_id}`);
  process.exit(0);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
