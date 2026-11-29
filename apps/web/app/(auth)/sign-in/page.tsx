import type { Metadata } from "next";

import { SignInForm } from "@/components/auth/sign-in-form";
import { safeNext } from "@/lib/schemas";
import { enabledSocialProviders } from "@/lib/server-env";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ next?: string; email?: string }> }) {
  const { next, email } = await searchParams;
  return <SignInForm providers={enabledSocialProviders()} next={safeNext(next)} defaultEmail={email ?? ""} />;
}
