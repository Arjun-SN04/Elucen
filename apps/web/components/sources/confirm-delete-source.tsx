"use client";

import { toast } from "sonner";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useDeleteSource, type Source } from "@/hooks/use-sources";

export function ConfirmDeleteSource({
  workspaceId,
  source,
  onOpenChange,
  onDeleted,
}: {
  workspaceId: string;
  source: Source | null;
  onOpenChange: (open: boolean) => void;
  onDeleted?: () => void;
}) {
  const remove = useDeleteSource(workspaceId);
  return (
    <AlertDialog open={!!source} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete this source?</AlertDialogTitle>
          <AlertDialogDescription>
            &ldquo;{source?.title}&rdquo; will be removed from your workspace and won&apos;t be used in answers.
            Existing answers keep their citations. This can&apos;t be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() => {
              if (!source) return;
              remove.mutate(source.id, {
                onSuccess: () => {
                  toast.success("Source deleted.");
                  onDeleted?.();
                },
                onError: (error) => toast.error(error.message),
              });
            }}
          >
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
