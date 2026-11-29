"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Link2 } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useAddLink } from "@/hooks/use-sources";
import { linkSchema, type LinkValues } from "@/lib/schemas";

export function AddLinkDialog({ workspaceId }: { workspaceId: string }) {
  const [open, setOpen] = useState(false);
  const addLink = useAddLink(workspaceId);
  const form = useForm<LinkValues>({ resolver: zodResolver(linkSchema), defaultValues: { url: "", title: "" } });
  const { errors, isSubmitting } = form.formState;

  async function submit(values: LinkValues) {
    try {
      const source = await addLink.mutateAsync({ url: values.url, title: values.title });
      toast.success(source.type === "youtube" ? "Video added. Fetching the transcript…" : "Link added. Reading the page…");
      form.reset();
      setOpen(false);
    } catch (error) {
      form.setError("root", { message: error instanceof Error ? error.message : "Couldn't add this link." });
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) form.reset();
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline">
          <Link2 className="size-4" aria-hidden /> Add link
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={form.handleSubmit(submit)} noValidate>
          <DialogHeader>
            <DialogTitle>Add a link</DialogTitle>
            <DialogDescription>A web page or a YouTube video. Elucen reads it and adds it to your sources.</DialogDescription>
          </DialogHeader>
          <FieldGroup className="py-4">
            {errors.root?.message && (
              <Alert variant="destructive">
                <AlertDescription>{errors.root.message}</AlertDescription>
              </Alert>
            )}
            <Field data-invalid={!!errors.url}>
              <FieldLabel htmlFor="link-url">Link</FieldLabel>
              <Input
                id="link-url"
                type="url"
                inputMode="url"
                placeholder="https://"
                autoFocus
                aria-invalid={!!errors.url}
                {...form.register("url")}
              />
              <FieldError errors={[errors.url]} />
            </Field>
            <Field>
              <FieldLabel htmlFor="link-title">Title (optional)</FieldLabel>
              <Input id="link-title" {...form.register("title")} />
              <FieldDescription>Leave empty to use the page or video title.</FieldDescription>
            </Field>
          </FieldGroup>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? "Adding…" : "Add link"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
