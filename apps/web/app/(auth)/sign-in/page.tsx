import type { Metadata } from "next";

import { SignInForm } from "@/components/auth/sign-in-form";
import { safeNext } from "@/lib/schemas";
import { redirectIfSignedIn } from "@/lib/session";
import { enabledSocialProviders } from "@/lib/server-env";

export const metadata: Metadata = { title: "Sign in · Elucen" };

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; email?: string; reset?: string }>;
}) {
  const { next, email, reset } = await searchParams;
  await redirectIfSignedIn(safeNext(next));
  return (
    <SignInForm
      providers={enabledSocialProviders()}
      next={safeNext(next)}
      defaultEmail={email ?? ""}
      notice={reset ? "Your password was changed. Sign in with your new password." : undefined}
    />
  );
}
