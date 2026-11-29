import { FileText, FileType2, Globe, Hash, PlayCircle, type LucideIcon } from "lucide-react";

import { LogoMark } from "@/components/brand/logo";

const SOURCES: { icon: LucideIcon; tone: string; name: string; kind: string; count: string }[] = [
  { icon: FileText, tone: "text-red-500 bg-red-50 dark:bg-red-950/40", name: "Annual report", kind: "PDF", count: "148 pages" },
  { icon: FileType2, tone: "text-blue-600 bg-blue-50 dark:bg-blue-950/40", name: "Team handbook", kind: "Word", count: "36 pages" },
  { icon: Globe, tone: "text-emerald-600 bg-emerald-50 dark:bg-emerald-950/40", name: "Help center", kind: "Web pages", count: "212 articles" },
  { icon: PlayCircle, tone: "text-rose-600 bg-rose-50 dark:bg-rose-950/40", name: "All-hands recording", kind: "YouTube", count: "54 minutes" },
  { icon: Hash, tone: "text-stone-600 bg-stone-100 dark:bg-stone-800/60", name: "Meeting notes", kind: "Markdown", count: "1,240 notes" },
];

const TEAMS = ["Research", "Support", "Operations", "Legal"];

/** Sources flowing into one workspace, which every team can ask (a hub diagram). */
export function KnowledgeHub() {
  return (
    <div className="grid items-center gap-8 lg:grid-cols-[1fr_auto_1fr]">
      <ul className="grid gap-2.5" aria-label="Example sources">
        {SOURCES.map(({ icon: Icon, tone, name, kind, count }) => (
          <li key={name} className="bg-background flex items-center gap-3 rounded-xl border px-4 py-3 shadow-sm">
            <span className={`grid size-9 shrink-0 place-items-center rounded-lg ${tone}`}>
              <Icon className="size-4" aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{name}</span>
              <span className="text-muted-foreground block text-xs">{kind}</span>
            </span>
            <span className="text-muted-foreground text-sm tabular-nums">{count}</span>
          </li>
        ))}
      </ul>

      <div className="relative mx-auto flex size-44 items-center justify-center" aria-hidden>
        <div className="absolute inset-0 rounded-full border border-dashed" />
        <div className="absolute inset-6 rounded-full border" />
        <div className="bg-background relative grid size-20 place-items-center rounded-2xl border shadow-md">
          <LogoMark className="size-11" />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5" aria-label="Teams that ask">
        {TEAMS.map((team) => (
          <div key={team} className="bg-background rounded-xl border p-4 shadow-sm">
            <p className="text-sm font-medium">{team}</p>
            <p className="text-muted-foreground mt-1 text-xs">Asks the same sources, gets cited answers</p>
          </div>
        ))}
      </div>
    </div>
  );
}
