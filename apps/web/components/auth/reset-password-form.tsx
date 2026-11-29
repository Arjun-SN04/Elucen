"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft, Loader2, LockKeyhole, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";

import { AuthHeading } from "@/components/auth/auth-heading";
import { PasswordInput, PasswordStrengthMeter } from "@/components/auth/password-input";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { resetPassword } from "@/lib/auth-client";
import { resetPasswordSchema, type ResetPasswordValues } from "@/lib/schemas";

function InvalidLink() {
  return (
    <div>
      <AuthHeading icon={TriangleAlert} title="This link has expired">
        Password reset links work once and for 1 hour. Request a new one to continue.
      </AuthHeading>
      <div className="grid gap-3">
        <Button asChild>
          <Link href="/forgot-password">Request a new link</Link>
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

/** Reached from the emailed link: Better Auth redirects here with `?token=` (or `?error=`). */
export function ResetPasswordForm({ token, error }: { token: string | null; error: string | null }) {
  const router = useRouter();
  const form = useForm<ResetPasswordValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { password: "", confirm: "" },
  });
  const { errors, isSubmitting } = form.formState;
  const password = form.watch("password");

  if (!token || error) return <InvalidLink />;

  async function onSubmit(values: ResetPasswordValues) {
    const { error: err } = await resetPassword({ newPassword: values.password, token: token! });
    if (err) {
      const expired = err.code === "INVALID_TOKEN" || err.status === 400;
      form.setError("root", {
        message: expired ? "This link has expired or was already used. Request a new one." : (err.message ?? "Couldn't reset your password."),
      });
      return;
    }
    router.replace("/sign-in?reset=1");
  }

  return (
    <div>
      <AuthHeading icon={LockKeyhole} title="Choose a new password">
        You&apos;ll be signed out on all devices, and can then sign in with the new password.
      </AuthHeading>
      <form onSubmit={form.handleSubmit(onSubmit)} noValidate>
        <FieldGroup>
          {errors.root?.message && (
            <Alert variant="destructive">
              <AlertDescription>
                {errors.root.message}{" "}
                <Link href="/forgot-password" className="underline underline-offset-4">
                  Request a new link
                </Link>
              </AlertDescription>
            </Alert>
          )}
          <Field data-invalid={!!errors.password}>
            <FieldLabel htmlFor="password">New password</FieldLabel>
            <PasswordInput id="password" autoComplete="new-password" autoFocus aria-invalid={!!errors.password} {...form.register("password")} />
            <PasswordStrengthMeter password={password} />
            <FieldError errors={[errors.password]} />
          </Field>
          <Field data-invalid={!!errors.confirm}>
            <FieldLabel htmlFor="confirm">Confirm new password</FieldLabel>
            <PasswordInput id="confirm" autoComplete="new-password" aria-invalid={!!errors.confirm} {...form.register("confirm")} />
            <FieldError errors={[errors.confirm]} />
          </Field>
          <Button type="submit" disabled={isSubmitting} className="w-full">
            {isSubmitting ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden /> Saving…
              </>
            ) : (
              "Set new password"
            )}
          </Button>
        </FieldGroup>
      </form>
    </div>
  );
}
