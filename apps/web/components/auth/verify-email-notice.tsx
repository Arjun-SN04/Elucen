"use client";

import { MailCheck } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { AuthHeading } from "@/components/auth/auth-heading";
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
    <div>
      <AuthHeading icon={MailCheck} title="Check your inbox">
          {email ? (
            <>
              We sent a verification link to <span className="text-foreground font-medium">{email}</span>.
            </>
          ) : (
            "We sent you a verification link."
          )}{" "}
          Click it to finish signing in.
      </AuthHeading>
      <div className="grid gap-3">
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
          <Link href={next === "/app" ? "/sign-in" : `/sign-in?next=${encodeURIComponent(next)}`}>Back to sign in</Link>
        </Button>
      </div>
    </div>
  );
}
