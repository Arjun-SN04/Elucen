"use client";

import { Loader2, X } from "lucide-react";
import { useCallback, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { useUploadFile } from "@/hooks/use-sources";
import { fileProblem } from "@/lib/schemas";

interface Upload {
  id: string;
  name: string;
  progress: number;
  error?: string;
}

const CONCURRENCY = 3;

/**
 * Uploads files straight to storage (presigned URLs) and registers them. Shows each file's
 * upload progress; once registered, processing progress appears in the source list.
 */
export function useUploadQueue(workspaceId: string) {
  const upload = useUploadFile(workspaceId);
  const [uploads, setUploads] = useState<Upload[]>([]);

  const start = useCallback(
    (files: File[]) => {
      const accepted: File[] = [];
      for (const file of files) {
        const problem = fileProblem(file);
        if (problem) toast.error(problem);
        else accepted.push(file);
      }
      if (!accepted.length) return;
      const entries = accepted.map((file) => ({ file, id: `${file.name}-${file.size}-${crypto.randomUUID()}` }));
      setUploads((u) => [...u, ...entries.map(({ file, id }) => ({ id, name: file.name, progress: 0 }))]);

      const queue = [...entries];
      const worker = async () => {
        for (let next = queue.shift(); next; next = queue.shift()) {
          const { file, id } = next;
          try {
            await upload.mutateAsync({
              file,
              onProgress: (fraction) =>
                setUploads((u) => u.map((x) => (x.id === id ? { ...x, progress: Math.round(fraction * 100) } : x))),
            });
            setUploads((u) => u.filter((x) => x.id !== id));
          } catch (error) {
            const message = error instanceof Error ? error.message : "Upload failed.";
            setUploads((u) => u.map((x) => (x.id === id ? { ...x, error: message } : x)));
          }
        }
      };
      for (let i = 0; i < Math.min(CONCURRENCY, entries.length); i++) void worker();
    },
    [upload],
  );

  const dismiss = useCallback((id: string) => setUploads((u) => u.filter((x) => x.id !== id)), []);
  return { uploads, start, dismiss };
}

export function UploadQueue({ uploads, onDismiss }: { uploads: Upload[]; onDismiss: (id: string) => void }) {
  if (!uploads.length) return null;
  return (
    <ul className="grid gap-2" aria-label="Uploads">
      {uploads.map((u) => (
        <li key={u.id} className="bg-muted/40 flex items-center gap-3 rounded-md border px-3 py-2 text-sm">
          {!u.error && <Loader2 className="text-muted-foreground size-4 animate-spin" aria-hidden />}
          <span className="min-w-0 flex-1 truncate">{u.name}</span>
          {u.error ? (
            <>
              <span className="text-destructive text-xs">{u.error}</span>
              <Button variant="ghost" size="icon" className="size-6" onClick={() => onDismiss(u.id)} aria-label="Dismiss">
                <X className="size-3.5" />
              </Button>
            </>
          ) : (
            <div className="flex items-center gap-2">
              <Progress value={u.progress} className="h-1.5 w-24" aria-label={`Uploading ${u.name}`} />
              <span className="text-muted-foreground w-9 text-right text-xs tabular-nums">{u.progress}%</span>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
