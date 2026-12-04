import { betterAuth } from "better-auth";
import { nextCookies } from "better-auth/next-js";
import { jwt } from "better-auth/plugins";
import { Pool } from "pg";

import { passwordChangedEmail, resetPasswordEmail, sendEmail, verificationEmail } from "./email";
import { enabledSocialProviders, nodePostgresUrl, serverEnv } from "./server-env";

const env = serverEnv();
const providers = enabledSocialProviders(env);

/**
 * Better Auth runs inside Next.js and owns the auth tables (user, session,
 * account, verification, jwks). It issues short-lived JWTs (JWT plugin) that the
 * browser sends to the API, which verifies them via `/api/auth/jwks`.
 */
export const auth = betterAuth({
  appName: "Elucen",
  baseURL: env.BETTER_AUTH_URL,
  secret: env.BETTER_AUTH_SECRET,
  trustedOrigins: [env.WEB_ORIGIN ?? env.BETTER_AUTH_URL],
  database: new Pool({ connectionString: nodePostgresUrl(env.DATABASE_URL) }),
  session: {
    // Stay signed in for 30 days; any visit after a day pushes the expiry out again.
    expiresIn: 60 * 60 * 24 * 30,
    updateAge: 60 * 60 * 24,
    // The session is also kept in a signed JWT cookie for 5 minutes, so most page loads
    // read it from the cookie instead of querying Postgres (which can be slow on Neon).
    cookieCache: { enabled: true, strategy: "jwt", maxAge: 5 * 60 },
  },
  emailAndPassword: {
    enabled: true,
    requireEmailVerification: env.REQUIRE_EMAIL_VERIFICATION,
    minPasswordLength: 8,
    maxPasswordLength: 128,
    // "Forgot password": Better Auth emails a link to /api/auth/reset-password/<token>, which
    // redirects to our /reset-password page with the token.
    sendResetPassword: async ({ user, url }) => {
      // Not awaited: the response time must not reveal whether the account exists.
      void sendEmail(resetPasswordEmail(user.email, user.name, url));
    },
    resetPasswordTokenExpiresIn: 60 * 60,
    revokeSessionsOnPasswordReset: true,
    onPasswordReset: async ({ user }) => {
      void sendEmail(passwordChangedEmail(user.email, user.name, `${env.BETTER_AUTH_URL}/sign-in`));
    },
  },
  emailVerification: {
    sendOnSignUp: env.REQUIRE_EMAIL_VERIFICATION,
    sendOnSignIn: env.REQUIRE_EMAIL_VERIFICATION,
    autoSignInAfterVerification: true,
    expiresIn: 60 * 60 * 24,
    sendVerificationEmail: async ({ user, url }) => {
      // Not awaited: avoids leaking account existence through response timing.
      void sendEmail(verificationEmail(user.email, user.name, url));
    },
  },
  socialProviders: {
    ...(providers.includes("google")
      ? { google: { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET } }
      : {}),
    ...(providers.includes("github")
      ? { github: { clientId: env.GITHUB_CLIENT_ID, clientSecret: env.GITHUB_CLIENT_SECRET } }
      : {}),
  },
  account: {
    accountLinking: { enabled: true, trustedProviders: ["google", "github"] },
  },
  rateLimit: {
    enabled: env.NODE_ENV === "production",
    window: 60,
    max: 100,
    customRules: {
      "/sign-in/email": { window: 60, max: 10 },
      "/sign-up/email": { window: 60, max: 5 },
      "/send-verification-email": { window: 60, max: 3 },
      "/request-password-reset": { window: 60, max: 3 },
      "/reset-password": { window: 60, max: 5 },
      "/change-password": { window: 60, max: 5 },
    },
  },
  plugins: [
    jwt({
      jwt: {
        issuer: env.BETTER_AUTH_URL,
        audience: env.BETTER_AUTH_URL,
        expirationTime: "15m",
        definePayload: ({ user }) => ({
          email: user.email,
          name: user.name,
          image: user.image ?? null,
          email_verified: user.emailVerified,
        }),
      },
    }),
    nextCookies(),
  ],
});

export type Session = typeof auth.$Infer.Session;
