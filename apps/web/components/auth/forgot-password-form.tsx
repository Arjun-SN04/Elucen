"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft, KeyRound, Loader2, MailCheck } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";

import { AuthHeading } from "@/components/auth/auth-heading";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { requestPasswordReset } from "@/lib/auth-client";
import { forgotPasswordSchema, type ForgotPasswordValues } from "@/lib/schemas";

export function ForgotPasswordForm({ defaultEmail }: { defaultEmail: string }) {
  const [sentTo, setSentTo] = useState<string | null>(null);
  const form = useForm<ForgotPasswordValues>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: defaultEmail },
  });
  const { errors, isSubmitting } = form.formState;

  async function onSubmit(values: ForgotPasswordValues) {
    const { error } = await requestPasswordReset({ email: values.email, redirectTo: "/reset-password" });
    if (error && error.status === 429) {
      form.setError("root", { message: "Too many requests. Wait a minute and try again." });
      return;
    }
    // Shown whether or not the account exists, so this page can't be used to find accounts.
    setSentTo(values.email);
  }

  if (sentTo) {
    return (
      <div>
        <AuthHeading icon={MailCheck} title="Check your inbox">
          If an account exists for <span className="text-foreground font-medium">{sentTo}</span>, we sent a link to
          reset its password. The link works for 1 hour.
        </AuthHeading>
        <div className="grid gap-3">
          <Button variant="outline" onClick={() => setSentTo(null)}>
            Use a different email
          </Button>
          <Button variant="ghost" asChild>
            <Link href="/sign-in">
              <ArrowLeft className="size-4" aria-hidden /> Back to sign in
            </Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div>
      <AuthHeading icon={KeyRound} title="Forgot your password?">
        Enter the email you signed up with and we&apos;ll send you a link to choose a new one.
      </AuthHeading>
      <form onSubmit={form.handleSubmit(onSubmit)} noValidate>
        <FieldGroup>
          {errors.root?.message && (
            <Alert variant="destructive">
              <AlertDescription>{errors.root.message}</AlertDescription>
            </Alert>
          )}
          <Field data-invalid={!!errors.email}>
            <FieldLabel htmlFor="email">Email</FieldLabel>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              autoFocus
              aria-invalid={!!errors.email}
              {...form.register("email")}
            />
            <FieldError errors={[errors.email]} />
          </Field>
          <Button type="submit" disabled={isSubmitting} className="w-full">
            {isSubmitting ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden /> Sending…
              </>
            ) : (
              "Send reset link"
            )}
          </Button>
        </FieldGroup>
      </form>
      <Button variant="ghost" asChild className="mt-4 w-full">
        <Link href="/sign-in">
          <ArrowLeft className="size-4" aria-hidden /> Back to sign in
        </Link>
      </Button>
    </div>
  );
}
