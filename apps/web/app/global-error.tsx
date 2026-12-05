"use client";

import { useEffect } from "react";

// The last-resort error screen (replaces the root layout). Reports to Sentry when it's set up.
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_SENTRY_DSN) void import("@sentry/nextjs").then((S) => S.captureException(error));
  }, [error]);
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", display: "grid", placeItems: "center", minHeight: "100vh" }}>
        <div style={{ textAlign: "center" }}>
          <h1 style={{ fontSize: 20, fontWeight: 600 }}>Something went wrong</h1>
          <p style={{ color: "#666", fontSize: 14 }}>The error has been reported. Try again.</p>
          <button onClick={reset} style={{ marginTop: 12, padding: "6px 14px", borderRadius: 6, border: "1px solid #ccc" }}>
            Try again
          </button>
        </div>
      </body>
    </html>
  );
}
