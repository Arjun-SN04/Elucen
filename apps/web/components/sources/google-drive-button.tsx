"use client";

import { Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { useImportFromDrive } from "@/hooks/use-sources";
import { GOOGLE_DRIVE_ENABLED, pickDriveFiles } from "@/lib/google-drive";

function DriveLogo() {
  return (
    <svg viewBox="0 0 87.3 78" className="size-4" aria-hidden>
      <path d="m6.6 66.85 3.85 6.65c.8 1.4 1.95 2.5 3.3 3.3l13.75-23.8H0c0 1.55.4 3.1 1.2 4.5z" fill="#0066da" />
      <path d="M43.65 25 29.9 1.2c-1.35.8-2.5 1.9-3.3 3.3L1.2 48.5A9.06 9.06 0 0 0 0 53h27.5z" fill="#00ac47" />
      <path d="M73.55 76.8c1.35-.8 2.5-1.9 3.3-3.3l1.6-2.75 7.65-13.25c.8-1.4 1.2-2.95 1.2-4.5H59.8l5.85 11.5z" fill="#ea4335" />
      <path d="M43.65 25 57.4 1.2C56.05.4 54.5 0 52.9 0H34.4c-1.6 0-3.15.45-4.5 1.2z" fill="#00832d" />
      <path d="M59.8 53H27.5L13.75 76.8c1.35.8 2.9 1.2 4.5 1.2h50.8c1.6 0 3.15-.45 4.5-1.2z" fill="#2684fc" />
      <path d="M73.4 26.5 60.7 4.5c-.8-1.4-1.95-2.5-3.3-3.3L43.65 25 59.8 53h27.45c0-1.55-.4-3.1-1.2-4.5z" fill="#ffba00" />
    </svg>
  );
}

/** "Google Drive": pick files in Google's picker and import them. Hidden unless configured. */
export function GoogleDriveButton({ workspaceId }: { workspaceId: string }) {
  const importFiles = useImportFromDrive(workspaceId);
  const [opening, setOpening] = useState(false);
  if (!GOOGLE_DRIVE_ENABLED) return null;
  const busy = opening || importFiles.isPending;

  async function run() {
    setOpening(true);
    let picked;
    try {
      picked = await pickDriveFiles();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't open Google Drive.");
      return;
    } finally {
      setOpening(false);
    }
    if (!picked || picked.files.length === 0) return;
    const pending = toast.loading(`Importing ${picked.files.length === 1 ? picked.files[0]!.name : `${picked.files.length} files`}…`);
    importFiles.mutate(
      { accessToken: picked.accessToken, fileIds: picked.files.map((f) => f.id) },
      {
        onSuccess: ({ sources, failed }) => {
          toast.dismiss(pending);
          if (sources.length) toast.success(`Added ${sources.length} ${sources.length === 1 ? "file" : "files"} from Google Drive`);
          for (const f of failed) toast.error(`${f.name ?? "A file"}: ${f.error}`);
        },
        onError: (error) => {
          toast.dismiss(pending);
          toast.error(error.message);
        },
      },
    );
  }

  return (
    <Button variant="outline" onClick={() => void run()} disabled={busy}>
      {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <DriveLogo />} Google Drive
    </Button>
  );
}
