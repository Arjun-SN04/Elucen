// Browser error reporting. Off unless NEXT_PUBLIC_SENTRY_DSN is set (at build time); the SDK is
// only downloaded when it is.
const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

if (dsn) {
  void import("@sentry/nextjs").then((Sentry) => {
    Sentry.init({
      dsn,
      environment: process.env.NODE_ENV,
      tracesSampleRate: Number(process.env.NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE ?? 0),
    });
    Sentry.setTag("component", "web-browser");
  });
}
