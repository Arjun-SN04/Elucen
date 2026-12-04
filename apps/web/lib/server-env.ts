import path from "node:path";

import { loadEnvConfig } from "@next/env";
import { z } from "zod";

// Next.js loads the root .env via next.config.ts. Tools that import lib/auth.ts
// directly (Better Auth CLI, seed script) run with cwd=apps/web and load it here.
if (process.env.BETTER_AUTH_SECRET === undefined) {
  loadEnvConfig(path.resolve(process.cwd(), "../.."), process.env.NODE_ENV !== "production", console, true);
}

const schema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    // The deployment, shared with apps/api. Not NODE_ENV: `next build` always sets that to production.
    ENVIRONMENT: z.enum(["development", "test", "production"]).default("development"),
    DATABASE_URL: z.string().min(1),
    BETTER_AUTH_SECRET: z.string().min(16, "BETTER_AUTH_SECRET must be at least 16 characters"),
    BETTER_AUTH_URL: z.url(),
    WEB_ORIGIN: z.url().optional(),
    GOOGLE_CLIENT_ID: z.string().optional().default(""),
    GOOGLE_CLIENT_SECRET: z.string().optional().default(""),
    GITHUB_CLIENT_ID: z.string().optional().default(""),
    GITHUB_CLIENT_SECRET: z.string().optional().default(""),
    SMTP_HOST: z.string().default("localhost"),
    SMTP_PORT: z.coerce.number().int().default(1025),
    SMTP_USER: z.string().optional().default(""),
    SMTP_PASSWORD: z.string().optional().default(""),
    SMTP_FROM: z.string().default("Elucen <no-reply@elucen.local>"),
    SMTP_STARTTLS: z
      .string()
      .optional()
      .transform((v) => v === "true"),
    // Development switch, shared with apps/api: "false" skips the emailed verification link.
    REQUIRE_EMAIL_VERIFICATION: z
      .string()
      .optional()
      .transform((v) => v !== "false"),
  })
  .refine((env) => env.ENVIRONMENT !== "production" || env.REQUIRE_EMAIL_VERIFICATION, {
    path: ["REQUIRE_EMAIL_VERIFICATION"],
    message: "can't be false in production",
  });

export type ServerEnv = z.infer<typeof schema>;

let cached: ServerEnv | undefined;

/** Server-only environment, validated on first use. */
export function serverEnv(): ServerEnv {
  if (!cached) {
    const parsed = schema.safeParse(process.env);
    if (!parsed.success) {
      const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
      throw new Error(`Invalid server environment: ${issues}`);
    }
    cached = parsed.data;
  }
  return cached;
}

export type SocialProvider = "google" | "github";

export function enabledSocialProviders(env: ServerEnv = serverEnv()): SocialProvider[] {
  const providers: SocialProvider[] = [];
  if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) providers.push("google");
  if (env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET) providers.push("github");
  return providers;
}

/**
 * One DATABASE_URL serves both apps. node-postgres needs the plain `postgresql://` scheme and
 * libpq's `sslmode`; asyncpg-only parameters are dropped.
 */
export function nodePostgresUrl(raw: string): string {
  const url = new URL(raw.replace(/^postgres(ql)?(\+asyncpg)?:/, "postgresql:"));
  const ssl = url.searchParams.get("ssl");
  if (ssl && !url.searchParams.has("sslmode")) {
    url.searchParams.set("sslmode", ssl === "true" || ssl === "1" ? "require" : ssl);
  }
  // node-postgres already treats prefer/require/verify-ca as verify-full, and warns on every start
  // that this will change. Ask for verify-full explicitly: same behaviour, no warning.
  const mode = url.searchParams.get("sslmode");
  if (mode === "prefer" || mode === "require" || mode === "verify-ca") url.searchParams.set("sslmode", "verify-full");
  for (const key of ["ssl", "prepared_statement_cache_size", "channel_binding"]) url.searchParams.delete(key);
  return url.toString();
}
