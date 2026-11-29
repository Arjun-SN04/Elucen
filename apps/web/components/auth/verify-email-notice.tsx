"use client";

import { MailCheck } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { sendVerificationEmail } from "@/lib/auth-client";

export function VerifyEmailNotice({ email, next, error }: { email: string; next: string; error?: string }) {
  const [sending, setSending] = useState(false);

  async function resend() {
    if (!email) return;
    setSending(true);
    const { error: err } = await sendVerificationEmail({ email, callbackURL: next });
    setSending(false);
    if (err) toast.error(err.message ?? "Couldn't send the email. Try again in a minute.");
    else toast.success("Verification email sent.");
  }

  return (
    <Card>
      <CardHeader className="items-center text-center">
        <span className="bg-muted mx-auto mb-2 flex size-12 items-center justify-center rounded-full">
          <MailCheck className="size-6" aria-hidden />
        </span>
        <CardTitle role="heading" aria-level={1} className="text-xl">Check your inbox</CardTitle>
        <CardDescription>
          {email ? (
            <>
              We sent a verification link to <span className="text-foreground font-medium">{email}</span>.
            </>
          ) : (
            "We sent you a verification link."
          )}{" "}
          Click it to finish signing in.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        {error && (
          <Alert variant="destructive">
            <AlertDescription>
              {error === "token_expired" || error === "TOKEN_EXPIRED"
                ? "That link has expired. Request a new one below."
                : "That link is invalid. Request a new one below."}
            </AlertDescription>
          </Alert>
        )}
        {email && (
          <Button variant="outline" onClick={resend} disabled={sending}>
            {sending ? "Sending…" : "Resend email"}
          </Button>
        )}
        <Button variant="ghost" asChild>
          <Link href={next === "/" ? "/sign-in" : `/sign-in?next=${encodeURIComponent(next)}`}>Back to sign in</Link>
        </Button>
      </CardContent>
    </Card>
  );
}
