"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowRight, Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Controller, useForm } from "react-hook-form";

import { AuthHeading } from "@/components/auth/auth-heading";
import { PasswordInput } from "@/components/auth/password-input";
import { SocialButtons } from "@/components/auth/social-buttons";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { signIn } from "@/lib/auth-client";
import { signInSchema, type SignInValues } from "@/lib/schemas";
import type { SocialProvider } from "@/lib/server-env";

export function SignInForm({
  providers,
  next,
  defaultEmail,
  notice,
}: {
  providers: SocialProvider[];
  next: string;
  defaultEmail: string;
  /** A message shown above the form, e.g. after resetting the password. */
  notice?: string;
}) {
  const router = useRouter();
  const form = useForm<SignInValues>({
    resolver: zodResolver(signInSchema),
    defaultValues: { email: defaultEmail, password: "", rememberMe: true },
  });
  const { errors, isSubmitting } = form.formState;

  async function onSubmit(values: SignInValues) {
    const { error } = await signIn.email({ ...values, callbackURL: next });
    if (!error) {
      router.replace(next);
      router.refresh();
      return;
    }
    if (error.code === "EMAIL_NOT_VERIFIED") {
      // Better Auth re-sends the verification email on sign-in (sendOnSignIn).
      router.push(`/verify-email?email=${encodeURIComponent(values.email)}&next=${encodeURIComponent(next)}`);
      return;
    }
    form.setError("root", { message: error.message ?? "Couldn't sign you in. Please try again." });
  }

  const withNext = (path: string) => (next === "/app" ? path : `${path}?next=${encodeURIComponent(next)}`);
  const email = form.watch("email");
  const forgotHref = `/forgot-password${email ? `?email=${encodeURIComponent(email)}` : ""}`;

  return (
    <div>
      <AuthHeading title="Welcome back">Sign in to your Elucen workspace.</AuthHeading>
      {notice && (
        <Alert className="mb-6 border-emerald-500/30 bg-emerald-500/5">
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      )}
      <SocialButtons providers={providers} callbackURL={next} />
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
          <Field data-invalid={!!errors.password}>
            <div className="flex items-center justify-between">
              <FieldLabel htmlFor="password">Password</FieldLabel>
              <Link href={forgotHref} className="text-muted-foreground hover:text-foreground text-sm underline-offset-4 hover:underline">
                Forgot password?
              </Link>
            </div>
            <PasswordInput
              id="password"
              autoComplete="current-password"
              aria-invalid={!!errors.password}
              {...form.register("password")}
            />
            <FieldError errors={[errors.password]} />
          </Field>
          <Controller
            control={form.control}
            name="rememberMe"
            render={({ field }) => (
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <Checkbox checked={field.value} onCheckedChange={(v) => field.onChange(v === true)} />
                Keep me signed in
              </label>
            )}
          />
          <Button type="submit" disabled={isSubmitting} className="w-full">
            {isSubmitting ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden /> Signing in…
              </>
            ) : (
              <>
                Sign in <ArrowRight className="size-4" aria-hidden />
              </>
            )}
          </Button>
        </FieldGroup>
      </form>
      <p className="text-muted-foreground mt-6 text-center text-sm">
        New to Elucen?{" "}
        <Link href={withNext("/sign-up")} className="text-foreground font-medium underline-offset-4 hover:underline">
          Create an account
        </Link>
      </p>
    </div>
  );
}
