import { CheckCircle2, CircleSlash, Clock, Loader2, XCircle } from "lucide-react";

import { cn } from "@/lib/utils";

const STATUS: Record<string, { label: string; icon: typeof Clock; className: string }> = {
  queued: { label: "Queued", icon: Clock, className: "text-muted-foreground" },
  running: { label: "Running", icon: Loader2, className: "text-primary" },
  scripting: { label: "Writing script", icon: Loader2, className: "text-primary" },
  speaking: { label: "Recording", icon: Loader2, className: "text-primary" },
  done: { label: "Done", icon: CheckCircle2, className: "text-emerald-600 dark:text-emerald-400" },
  failed: { label: "Failed", icon: XCircle, className: "text-destructive" },
  cancelled: { label: "Cancelled", icon: CircleSlash, className: "text-muted-foreground" },
};

/** A status with an icon; spinning while work is in progress. */
export function RunStatusBadge({ status, className }: { status: string; className?: string }) {
  const s = STATUS[status] ?? STATUS.queued!;
  const Icon = s.icon;
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1 text-xs font-medium", s.className, className)}>
      <Icon className={cn("size-3.5", Icon === Loader2 && "animate-spin")} aria-hidden /> {s.label}
    </span>
  );
}
