import path from "node:path";

import { loadEnvConfig } from "@next/env";
import type { NextConfig } from "next";

// Single source of env for the monorepo: the repo-root `.env` (see .env.example).
// forceReload: Next already loaded (and cached) env from apps/web, where there is none.
loadEnvConfig(path.resolve(__dirname, "../.."), process.env.NODE_ENV !== "production", console, true);

const isProd = process.env.NODE_ENV === "production";
const apiOrigin = new URL(process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000").origin;
// Browsers upload to and download from object storage directly (presigned URLs).
const storageOrigin = new URL(
  process.env.S3_PUBLIC_ENDPOINT_URL || process.env.S3_ENDPOINT_URL || "http://localhost:9000",
).origin;

const csp = [
  "default-src 'self'",
  // Next.js needs inline scripts for hydration; eval only in dev (React refresh).
  `script-src 'self' 'unsafe-inline'${isProd ? "" : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  `connect-src 'self' ${apiOrigin} ${storageOrigin}${isProd ? "" : " ws:"}`,
  // pdf.js runs in a worker served from our own origin.
  "worker-src 'self' blob:",
  // Cited YouTube videos play in a privacy-enhanced embed.
  "frame-src https://www.youtube-nocookie.com",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self' https://accounts.google.com https://github.com",
  "object-src 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  ...(isProd
    ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" }]
    : []),
];

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: path.resolve(__dirname, "../.."),
  transpilePackages: ["@elucen/api-client"],
  // Import only the parts of these libraries a page uses (fewer modules to build and ship).
  experimental: { optimizePackageImports: ["@animate-ui/react", "motion", "radix-ui", "lucide-react"] },
  poweredByHeader: false,
  // The floating "N" development badge; never shown in production anyway.
  devIndicators: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
