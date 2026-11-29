import type { Metadata } from "next";

import { VerifyEmailNotice } from "@/components/auth/verify-email-notice";
import { safeNext } from "@/lib/schemas";

export const metadata: Metadata = { title: "Verify your email" };

export default async function VerifyEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ email?: string; next?: string; error?: string }>;
}) {
  const { email, next, error } = await searchParams;
  return <VerifyEmailNotice email={email ?? ""} next={safeNext(next)} error={error} />;
}
