import { CheckCircle2, FileText, FileType2, Globe, Hash, PlayCircle, type LucideIcon } from "lucide-react";

import { LogoMark } from "@/components/brand/logo";

const SOURCES: { icon: LucideIcon; tone: string; name: string; meta: string }[] = [
  { icon: FileText, tone: "text-red-500", name: "Annual report 2026.pdf", meta: "148 pages" },
  { icon: FileType2, tone: "text-blue-600 dark:text-blue-400", name: "Team handbook.docx", meta: "36 pages" },
  { icon: Globe, tone: "text-emerald-600 dark:text-emerald-400", name: "Help center", meta: "212 articles" },
  { icon: PlayCircle, tone: "text-rose-600 dark:text-rose-400", name: "All-hands recording", meta: "54 min" },
  { icon: Hash, tone: "text-muted-foreground", name: "Meeting notes", meta: "1,240 notes" },
];

/** One clean, app-like card: a workspace's sources, all indexed and ready. */
export function KnowledgeHub() {
  return (
    <div className="bg-background overflow-hidden rounded-2xl border shadow-xl shadow-black/5">
      <div className="flex items-center gap-3 border-b px-6 py-4">
        <LogoMark className="size-7" />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">Company knowledge</p>
          <p className="text-muted-foreground text-xs">5 sources · 2,016 passages indexed</p>
        </div>
      </div>
      <ul className="divide-y">
        {SOURCES.map(({ icon: Icon, tone, name, meta }) => (
          <li key={name} className="flex items-center gap-3.5 px-6 py-3.5">
            <Icon className={`size-4 shrink-0 ${tone}`} aria-hidden />
            <span className="min-w-0 flex-1 truncate text-sm font-medium">{name}</span>
            <span className="text-muted-foreground hidden text-sm tabular-nums sm:inline">{meta}</span>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
              <CheckCircle2 className="size-3" aria-hidden /> Ready
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
