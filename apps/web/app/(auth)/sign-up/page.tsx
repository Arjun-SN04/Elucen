import type { Metadata } from "next";

import { SignUpForm } from "@/components/auth/sign-up-form";
import { safeNext } from "@/lib/schemas";
import { redirectIfSignedIn } from "@/lib/session";
import { enabledSocialProviders } from "@/lib/server-env";

export const metadata: Metadata = { title: "Create account" };

export default async function SignUpPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; email?: string }>;
}) {
  const { next, email } = await searchParams;
  await redirectIfSignedIn(safeNext(next));
  return <SignUpForm providers={enabledSocialProviders()} next={safeNext(next)} defaultEmail={email ?? ""} />;
}
