import { BookOpen, FileText, FileType2, Globe, Hash, Newspaper, PlayCircle, ScrollText, type LucideIcon } from "lucide-react";

const ITEMS: { icon: LucideIcon; label: string }[] = [
  { icon: FileText, label: "PDF reports" },
  { icon: FileType2, label: "Word documents" },
  { icon: Globe, label: "Web pages" },
  { icon: PlayCircle, label: "YouTube videos" },
  { icon: Hash, label: "Markdown notes" },
  { icon: BookOpen, label: "Research papers" },
  { icon: ScrollText, label: "Policies & manuals" },
  { icon: Newspaper, label: "Articles" },
];

/** An endlessly scrolling strip of the kinds of sources Elucen reads (pauses on hover). */
export function SourceMarquee() {
  const row = [...ITEMS, ...ITEMS];
  return (
    <div className="group relative overflow-hidden py-2 [mask-image:linear-gradient(to_right,transparent,black_12%,black_88%,transparent)]">
      <div className="animate-marquee flex w-max gap-3 group-hover:[animation-play-state:paused]">
        {row.map(({ icon: Icon, label }, i) => (
          <span
            key={`${label}-${i}`}
            className="bg-background/60 text-muted-foreground flex items-center gap-2 rounded-full border px-4 py-2 text-sm whitespace-nowrap backdrop-blur"
            aria-hidden={i >= ITEMS.length}
          >
            <Icon className="text-primary size-4" aria-hidden /> {label}
          </span>
        ))}
      </div>
    </div>
  );
}
