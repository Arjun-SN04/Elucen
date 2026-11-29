"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Controller, useForm } from "react-hook-form";

import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { invitableRoles, ROLE_DESCRIPTIONS, ROLE_LABELS, type Role } from "@/lib/roles";
import { inviteSchema, type InviteValues } from "@/lib/schemas";

export interface InviteMemberFormProps {
  actorRole: Role;
  /** Resolve on success; throw an Error with a user-facing message on failure. */
  onSubmit: (values: InviteValues) => Promise<void>;
  onCancel?: () => void;
}

export function InviteMemberForm({ actorRole, onSubmit, onCancel }: InviteMemberFormProps) {
  const roles = invitableRoles(actorRole);
  const form = useForm<InviteValues>({
    resolver: zodResolver(inviteSchema),
    defaultValues: { email: "", role: "editor" },
  });
  const { errors, isSubmitting } = form.formState;
  const role = form.watch("role");

  async function submit(values: InviteValues) {
    try {
      await onSubmit({ ...values, email: values.email.trim().toLowerCase() });
      form.reset({ email: "", role: values.role });
    } catch (error) {
      form.setError("root", { message: error instanceof Error ? error.message : "Couldn't send the invite." });
    }
  }

  return (
    <form onSubmit={form.handleSubmit(submit)} noValidate>
      <FieldGroup>
        <Field data-invalid={!!errors.email}>
          <FieldLabel htmlFor="invite-email">Email</FieldLabel>
          <Input
            id="invite-email"
            type="email"
            placeholder="teammate@company.com"
            autoComplete="off"
            aria-invalid={!!errors.email}
            {...form.register("email")}
          />
          <FieldError errors={[errors.email]} />
        </Field>
        <Field>
          <FieldLabel htmlFor="invite-role">Role</FieldLabel>
          <Controller
            control={form.control}
            name="role"
            render={({ field }) => (
              <Select value={field.value} onValueChange={field.onChange}>
                <SelectTrigger id="invite-role" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {roles.map((r) => (
                    <SelectItem key={r} value={r}>
                      {ROLE_LABELS[r]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
          <FieldDescription>{ROLE_DESCRIPTIONS[role]}</FieldDescription>
        </Field>
        <FieldError errors={[errors.root]} />
        <div className="flex justify-end gap-2">
          {onCancel && (
            <Button type="button" variant="outline" onClick={onCancel}>
              Cancel
            </Button>
          )}
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? "Sending…" : "Send invite"}
          </Button>
        </div>
      </FieldGroup>
    </form>
  );
}
