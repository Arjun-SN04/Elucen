"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { IconPicker } from "@/components/workspace/icon-picker";
import { ApiKeysSettings } from "@/components/workspace/api-keys-settings";
import { PlanSummary } from "@/components/workspace/billing-settings";
import { useCurrentWorkspace } from "@/components/workspace/workspace-context";
import {
  AboutSettings,
  AnswerPreferences,
  TransferOwnership,
  UsageOverview,
} from "@/components/workspace/workspace-settings-sections";
import { useDeleteWorkspace, useMe, useRemoveMember, useUpdateWorkspace } from "@/hooks/use-workspaces";
import { ApiError } from "@/lib/api";
import { atLeast } from "@/lib/roles";
import { workspaceSchema, type WorkspaceValues } from "@/lib/schemas";
import { useWorkspaceStore } from "@/stores/workspace-store";

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback;
}

export function WorkspaceSettings() {
  const workspace = useCurrentWorkspace();
  const canEdit = atLeast(workspace.role, "admin");

  return (
    <div className="mx-auto grid max-w-3xl gap-6 p-6 md:p-10">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="text-muted-foreground mt-1 text-sm">
          Manage how this workspace looks, how it answers, and who owns it.
        </p>
      </div>
      <GeneralSettings key={workspace.id + workspace.name + (workspace.icon ?? "")} disabled={!canEdit} />
      <AboutSettings
        key={`about-${workspace.id}-${workspace.description ?? ""}-${(workspace.starter_questions ?? []).join("|")}`}
        disabled={!canEdit}
      />
      <AnswerPreferences disabled={!canEdit} />
      <PlanSummary />
      <UsageOverview />
      <ApiKeysSettings />
      <DangerZone />
    </div>
  );
}

function GeneralSettings({ disabled }: { disabled: boolean }) {
  const workspace = useCurrentWorkspace();
  const update = useUpdateWorkspace(workspace.id);
  const form = useForm<WorkspaceValues>({
    resolver: zodResolver(workspaceSchema),
    defaultValues: { name: workspace.name, icon: workspace.icon ?? "" },
  });
  const { errors, isSubmitting, isDirty } = form.formState;

  async function onSubmit(values: WorkspaceValues) {
    try {
      await update.mutateAsync({ name: values.name, icon: values.icon || null });
      toast.success("Workspace updated");
    } catch (error) {
      form.setError("root", { message: errorMessage(error, "Couldn't save changes.") });
    }
  }

  return (
    <Card>
      <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="flex flex-col gap-(--card-spacing)">
        <CardHeader>
          <CardTitle className="text-base">General</CardTitle>
          <CardDescription>
            {disabled ? "Only admins and owners can change these settings." : "Name and icon shown in the sidebar."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <Field data-invalid={!!errors.name}>
              <FieldLabel htmlFor="ws-name">Name</FieldLabel>
              <Input id="ws-name" disabled={disabled} aria-invalid={!!errors.name} {...form.register("name")} />
              <FieldError errors={[errors.name]} />
            </Field>
            <Field data-invalid={!!errors.icon}>
              <FieldLabel>Icon</FieldLabel>
              <Controller
                control={form.control}
                name="icon"
                render={({ field }) => (
                  <IconPicker
                    value={field.value ?? ""}
                    onChange={(next) => field.onChange(next)}
                    initial={(form.watch("name") || workspace.name).slice(0, 1).toUpperCase()}
                    disabled={disabled}
                  />
                )}
              />
              <FieldDescription>Shown in the sidebar and the workspace switcher.</FieldDescription>
            </Field>
            <FieldError errors={[errors.root]} />
          </FieldGroup>
        </CardContent>
        {!disabled && (
          <CardFooter className="mt-2 justify-end">
            <Button type="submit" disabled={isSubmitting || !isDirty}>
              {isSubmitting ? "Saving…" : "Save changes"}
            </Button>
          </CardFooter>
        )}
      </form>
    </Card>
  );
}

function DangerZone() {
  const workspace = useCurrentWorkspace();
  const me = useMe();
  const router = useRouter();
  const setLast = useWorkspaceStore((s) => s.setLastWorkspaceId);
  const leave = useRemoveMember(workspace.id);
  const del = useDeleteWorkspace(workspace.id);
  const [confirm, setConfirm] = useState<"leave" | "delete" | null>(null);
  const [typed, setTyped] = useState("");
  const isOwner = workspace.role === "owner";

  async function run() {
    try {
      if (confirm === "delete") {
        await del.mutateAsync();
        toast.success(`Deleted ${workspace.name}`);
      } else if (confirm === "leave" && me.data) {
        await leave.mutateAsync(me.data.user.id);
        toast.success(`You left ${workspace.name}`);
      }
      setLast(null);
      setConfirm(null);
      router.replace("/app");
    } catch (error) {
      toast.error(errorMessage(error, "That didn't work. Please try again."));
    }
  }

  const pending = leave.isPending || del.isPending;

  return (
    <Card className="border-destructive/40">
      <CardHeader>
        <CardTitle className="text-base">Danger zone</CardTitle>
        <CardDescription>These actions can&apos;t be undone.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {isOwner && <TransferOwnership />}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm">
            <p className="font-medium">Leave workspace</p>
            <p className="text-muted-foreground">You&apos;ll lose access until someone invites you again.</p>
          </div>
          <Button variant="outline" onClick={() => setConfirm("leave")}>
            Leave
          </Button>
        </div>
        {isOwner && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm">
              <p className="font-medium">Delete workspace</p>
              <p className="text-muted-foreground">Permanently delete this workspace for everyone.</p>
            </div>
            <Button variant="destructive" onClick={() => setConfirm("delete")}>
              Delete workspace
            </Button>
          </div>
        )}
      </CardContent>

      <Dialog
        open={confirm !== null}
        onOpenChange={(open) => {
          if (!open) {
            setConfirm(null);
            setTyped("");
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{confirm === "delete" ? "Delete workspace?" : "Leave workspace?"}</DialogTitle>
            <DialogDescription>
              {confirm === "delete"
                ? `This permanently deletes "${workspace.name}" and removes everyone's access.`
                : `You'll no longer be able to open "${workspace.name}".`}
            </DialogDescription>
          </DialogHeader>
          {confirm === "delete" && (
            <Field>
              <FieldLabel htmlFor="confirm-name">Type the workspace name to confirm</FieldLabel>
              <Input id="confirm-name" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
            </Field>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirm(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={pending || (confirm === "delete" && typed !== workspace.name)}
              onClick={() => void run()}
            >
              {pending ? "Working…" : confirm === "delete" ? "Delete" : "Leave"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
