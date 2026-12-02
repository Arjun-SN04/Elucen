import { SlidingNumber } from "@animate-ui/react/primitives/texts/sliding-number";
import {
  AudioLines,
  BookOpen,
  CircleAlert,
  CircleCheck,
  CirclePlay,
  FileText,
  FileType2,
  Film,
  Globe,
  Hash,
  NotebookText,
  Presentation,
  Sheet,
  type LucideIcon,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import type { Source } from "@/hooks/use-sources";
import { cn } from "@/lib/utils";

const ICONS: Record<string, { icon: LucideIcon; label: string; className: string }> = {
  pdf: { icon: FileText, label: "PDF", className: "text-red-600 dark:text-red-400" },
  docx: { icon: FileType2, label: "Word document", className: "text-blue-600 dark:text-blue-400" },
  txt: { icon: FileText, label: "Text file", className: "text-muted-foreground" },
  md: { icon: Hash, label: "Markdown", className: "text-muted-foreground" },
  url: { icon: Globe, label: "Web page", className: "text-emerald-600 dark:text-emerald-400" },
  youtube: { icon: CirclePlay, label: "YouTube video", className: "text-red-600 dark:text-red-400" },
  web: { icon: Globe, label: "Web search result", className: "text-sky-600 dark:text-sky-400" },
  page: { icon: NotebookText, label: "Page", className: "text-muted-foreground" },
  pptx: { icon: Presentation, label: "PowerPoint", className: "text-orange-600 dark:text-orange-400" },
  xlsx: { icon: Sheet, label: "Excel spreadsheet", className: "text-green-600 dark:text-green-400" },
  csv: { icon: Sheet, label: "CSV table", className: "text-green-600 dark:text-green-400" },
  epub: { icon: BookOpen, label: "EPUB book", className: "text-amber-700 dark:text-amber-400" },
  audio: { icon: AudioLines, label: "Audio recording", className: "text-violet-600 dark:text-violet-400" },
  video: { icon: Film, label: "Video recording", className: "text-violet-600 dark:text-violet-400" },
};

export function sourceTypeLabel(type: string): string {
  return ICONS[type]?.label ?? "Source";
}

export function SourceIcon({ type, className }: { type: string; className?: string }) {
  const entry = ICONS[type] ?? ICONS.txt!;
  const Icon = entry.icon;
  return <Icon className={cn("size-4 shrink-0", entry.className, className)} aria-label={entry.label} role="img" />;
}

export function SourceStatus({ source }: { source: Pick<Source, "status" | "progress" | "error"> }) {
  if (source.status === "ready") {
    return (
      <Badge variant="secondary" className="gap-1 border-emerald-500/20 bg-emerald-500/10 font-normal text-emerald-700 dark:text-emerald-400">
        <CircleCheck className="size-3" aria-hidden /> Ready
      </Badge>
    );
  }
  if (source.status === "failed") {
    return (
      <Badge variant="destructive" className="gap-1 font-normal" title={source.error ?? undefined}>
        <CircleAlert className="size-3" aria-hidden /> Failed
      </Badge>
    );
  }
  const label = source.status === "pending" ? "Queued" : `Processing ${source.progress}%`;
  return (
    <div className="flex min-w-32 items-center gap-2" role="status" aria-label={label}>
      <Progress value={source.status === "pending" ? 2 : source.progress} className="h-1.5 w-20" />
      <span className="text-muted-foreground inline-flex text-xs tabular-nums">
        {source.status === "pending" ? (
          "Queued"
        ) : (
          <>
            <SlidingNumber number={source.progress} />%
          </>
        )}
      </span>
    </div>
  );
}
