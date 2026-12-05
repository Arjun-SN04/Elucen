"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { KeyRound, LogOut, UserRound } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";

import { PasswordInput, PasswordStrengthMeter } from "@/components/auth/password-input";
import { UserAvatar } from "@/components/layout/user-avatar";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { authClient, changePassword, updateUser, useSession } from "@/lib/auth-client";
import { clearApiToken } from "@/lib/api";
import { changePasswordSchema, type ChangePasswordValues } from "@/lib/schemas";

const profileSchema = z.object({ name: z.string().trim().min(1, "Enter your name.").max(100) });

function ProfileCard({ name, email, image }: { name: string; email: string; image: string | null | undefined }) {
  const form = useForm<z.infer<typeof profileSchema>>({ resolver: zodResolver(profileSchema), defaultValues: { name } });
  const { errors, isSubmitting, isDirty } = form.formState;

  async function save(values: z.infer<typeof profileSchema>) {
    const { error } = await updateUser({ name: values.name });
    if (error) {
      toast.error(error.message ?? "Couldn't save your name.");
      return;
    }
    clearApiToken(); // the next API token carries the new name
    form.reset(values);
    toast.success("Name updated.");
  }

  return (
    <Card>
      <form onSubmit={form.handleSubmit(save)} noValidate className="flex flex-col gap-(--card-spacing)">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <UserRound className="size-4" aria-hidden /> Profile
          </CardTitle>
          <CardDescription>How you appear to people in your workspaces.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="mb-6 flex items-center gap-3">
            <UserAvatar name={form.watch("name") || name} email={email} image={image} className="size-12" />
            <div className="min-w-0">
              <p className="truncate font-medium">{form.watch("name") || name}</p>
              <p className="text-muted-foreground truncate text-sm">{email}</p>
            </div>
          </div>
          <FieldGroup>
            <Field data-invalid={!!errors.name}>
              <FieldLabel htmlFor="account-name">Name</FieldLabel>
              <Input id="account-name" autoComplete="name" aria-invalid={!!errors.name} {...form.register("name")} />
              <FieldError errors={[errors.name]} />
            </Field>
            <Field>
              <FieldLabel htmlFor="account-email">Email</FieldLabel>
              <Input id="account-email" value={email} disabled readOnly />
              <FieldDescription>Your email is your sign-in name and can&apos;t be changed here.</FieldDescription>
            </Field>
          </FieldGroup>
        </CardContent>
        <CardFooter className="mt-2 justify-end">
          <Button type="submit" disabled={isSubmitting || !isDirty}>
            {isSubmitting ? "Saving…" : "Save"}
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}

function PasswordCard() {
  const form = useForm<ChangePasswordValues & { signOutOthers: boolean }>({
    resolver: zodResolver(changePasswordSchema.and(z.object({ signOutOthers: z.boolean() }))),
    defaultValues: { current: "", password: "", confirm: "", signOutOthers: true },
  });
  const { errors, isSubmitting } = form.formState;
  const password = form.watch("password");

  async function save(values: ChangePasswordValues & { signOutOthers: boolean }) {
    const { error } = await changePassword({
      currentPassword: values.current,
      newPassword: values.password,
      revokeOtherSessions: values.signOutOthers,
    });
    if (error) {
      if (error.code === "INVALID_PASSWORD") form.setError("current", { message: "That's not your current password." });
      else form.setError("root", { message: error.message ?? "Couldn't change your password." });
      return;
    }
    form.reset({ current: "", password: "", confirm: "", signOutOthers: values.signOutOthers });
    toast.success(values.signOutOthers ? "Password changed. Other devices were signed out." : "Password changed.");
  }

  return (
    <Card>
      <form onSubmit={form.handleSubmit(save)} noValidate className="flex flex-col gap-(--card-spacing)">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <KeyRound className="size-4" aria-hidden /> Password
          </CardTitle>
          <CardDescription>
            Change the password you sign in with. Forgot it?{" "}
            <Link href="/forgot-password" className="text-foreground underline underline-offset-4">
              Reset it by email
            </Link>
            .
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            {errors.root?.message && (
              <Alert variant="destructive">
                <AlertDescription>{errors.root.message}</AlertDescription>
              </Alert>
            )}
            <Field data-invalid={!!errors.current}>
              <FieldLabel htmlFor="current-password">Current password</FieldLabel>
              <PasswordInput id="current-password" autoComplete="current-password" aria-invalid={!!errors.current} {...form.register("current")} />
              <FieldError errors={[errors.current]} />
            </Field>
            <Field data-invalid={!!errors.password}>
              <FieldLabel htmlFor="new-password">New password</FieldLabel>
              <PasswordInput id="new-password" autoComplete="new-password" aria-invalid={!!errors.password} {...form.register("password")} />
              <PasswordStrengthMeter password={password} />
              <FieldError errors={[errors.password]} />
            </Field>
            <Field data-invalid={!!errors.confirm}>
              <FieldLabel htmlFor="confirm-password">Confirm new password</FieldLabel>
              <PasswordInput id="confirm-password" autoComplete="new-password" aria-invalid={!!errors.confirm} {...form.register("confirm")} />
              <FieldError errors={[errors.confirm]} />
            </Field>
            <Controller
              control={form.control}
              name="signOutOthers"
              render={({ field }) => (
                <label className="flex cursor-pointer items-center gap-2 text-sm">
                  <Checkbox checked={field.value} onCheckedChange={(v) => field.onChange(v === true)} />
                  Sign out of all other devices
                </label>
              )}
            />
          </FieldGroup>
        </CardContent>
        <CardFooter className="mt-2 justify-end">
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? "Changing…" : "Change password"}
          </Button>
        </CardFooter>
      </form>
    </Card>
  );
}

function SessionsCard() {
  const [pending, setPending] = useState(false);
  async function signOutOthers() {
    setPending(true);
    const { error } = await authClient.revokeOtherSessions();
    setPending(false);
    if (error) toast.error(error.message ?? "Couldn't sign out other devices.");
    else toast.success("Signed out of all other devices.");
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <LogOut className="size-4" aria-hidden /> Devices
        </CardTitle>
        <CardDescription>
          Signed in on a shared or lost device? Sign out everywhere except here.
        </CardDescription>
      </CardHeader>
      <CardFooter className="mt-6 justify-end">
        <Button variant="outline" onClick={() => void signOutOthers()} disabled={pending}>
          {pending ? "Signing out…" : "Sign out of other devices"}
        </Button>
      </CardFooter>
    </Card>
  );
}

export function AccountSettings() {
  const { data: session, isPending } = useSession();
  const user = session?.user;
  return (
    <div className="mx-auto grid max-w-2xl gap-6 p-6 md:p-10">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Account</h1>
        <p className="text-muted-foreground mt-1 text-sm">Your profile, password and signed-in devices.</p>
      </div>
      {isPending || !user ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <>
          <ProfileCard key={user.name} name={user.name} email={user.email} image={user.image} />
          <PasswordCard />
          <SessionsCard />
        </>
      )}
    </div>
  );
}
