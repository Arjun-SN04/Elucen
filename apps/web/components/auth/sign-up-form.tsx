"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowRight, Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";

import { AuthHeading } from "@/components/auth/auth-heading";
import { PasswordInput, PasswordStrengthMeter } from "@/components/auth/password-input";
import { SocialButtons } from "@/components/auth/social-buttons";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { signUp } from "@/lib/auth-client";
import { signUpSchema, type SignUpValues } from "@/lib/schemas";
import type { SocialProvider } from "@/lib/server-env";

export function SignUpForm({
  providers,
  next,
  defaultEmail,
}: {
  providers: SocialProvider[];
  next: string;
  defaultEmail: string;
}) {
  const router = useRouter();
  const form = useForm<SignUpValues>({
    resolver: zodResolver(signUpSchema),
    defaultValues: { name: "", email: defaultEmail, password: "" },
  });
  const { errors, isSubmitting } = form.formState;
  const password = form.watch("password");

  async function onSubmit(values: SignUpValues) {
    // After clicking the emailed link the user is signed in and sent to `next`.
    const { data, error } = await signUp.email({ ...values, callbackURL: next });
    if (error) {
      form.setError("root", { message: error.message ?? "Couldn't create your account. Please try again." });
      return;
    }
    // A session token means verification is switched off (REQUIRE_EMAIL_VERIFICATION=false):
    // the user is already signed in.
    if (data?.token) {
      router.push(next);
      router.refresh();
      return;
    }
    router.push(`/verify-email?email=${encodeURIComponent(values.email)}&next=${encodeURIComponent(next)}`);
  }

  const signInHref = next === "/app" ? "/sign-in" : `/sign-in?next=${encodeURIComponent(next)}`;

  return (
    <div>
      <AuthHeading title="Create your account">Bring your knowledge together, with answers you can verify.</AuthHeading>
      <SocialButtons providers={providers} callbackURL={next} />
      <form onSubmit={form.handleSubmit(onSubmit)} noValidate>
        <FieldGroup>
          {errors.root?.message && (
            <Alert variant="destructive">
              <AlertDescription>{errors.root.message}</AlertDescription>
            </Alert>
          )}
          <Field data-invalid={!!errors.name}>
            <FieldLabel htmlFor="name">Name</FieldLabel>
            <Input id="name" autoComplete="name" placeholder="Ada Lovelace" autoFocus aria-invalid={!!errors.name} {...form.register("name")} />
            <FieldError errors={[errors.name]} />
          </Field>
          <Field data-invalid={!!errors.email}>
            <FieldLabel htmlFor="email">Email</FieldLabel>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              aria-invalid={!!errors.email}
              {...form.register("email")}
            />
            <FieldError errors={[errors.email]} />
          </Field>
          <Field data-invalid={!!errors.password}>
            <FieldLabel htmlFor="password">Password</FieldLabel>
            <PasswordInput id="password" autoComplete="new-password" aria-invalid={!!errors.password} {...form.register("password")} />
            {password ? (
              <PasswordStrengthMeter password={password} />
            ) : (
              !errors.password && <p className="text-muted-foreground text-xs">At least 8 characters.</p>
            )}
            <FieldError errors={[errors.password]} />
          </Field>
          <Button type="submit" disabled={isSubmitting} className="w-full">
            {isSubmitting ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden /> Creating account…
              </>
            ) : (
              <>
                Create account <ArrowRight className="size-4" aria-hidden />
              </>
            )}
          </Button>
        </FieldGroup>
      </form>
      <p className="text-muted-foreground mt-6 text-center text-sm">
        Already have an account?{" "}
        <Link href={signInHref} className="text-foreground font-medium underline-offset-4 hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}
