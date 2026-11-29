import { FileText, Globe, Hash, MessageSquare, PlayCircle } from "lucide-react";
import Image from "next/image";

import { LogoMark } from "@/components/brand/logo";

const CASES = [
  {
    photo: "/photos/review.webp",
    alt: "Two people reviewing printed documents at a table",
    title: "Policy and legal teams",
    text: "Find the clause, see the page.",
    workspace: "Policies",
    items: [
      { icon: FileText, label: "Employee handbook.pdf" },
      { icon: FileText, label: "Vendor contract.pdf" },
    ],
  },
  {
    photo: "/photos/team.webp",
    alt: "A team gathered around a laptop",
    title: "Product teams",
    text: "One place to ask about research and specs.",
    workspace: "Product",
    items: [
      { icon: Hash, label: "Interview notes.md" },
      { icon: Globe, label: "Competitor pages" },
    ],
  },
  {
    photo: "/photos/library.webp",
    alt: "A library with tall bookshelves",
    title: "Researchers",
    text: "Trace every finding back to its source.",
    workspace: "Thesis",
    items: [
      { icon: FileText, label: "Literature review.pdf" },
      { icon: PlayCircle, label: "Conference talk" },
    ],
  },
  {
    photo: "/photos/hero.webp",
    alt: "A student working on a laptop",
    title: "Students",
    text: "Study from your own readings and lectures.",
    workspace: "Biology 201",
    items: [
      { icon: PlayCircle, label: "Lecture 4 recording" },
      { icon: FileText, label: "Chapter 7.pdf" },
    ],
  },
];

/** Photo cards with a small workspace sidebar, in a horizontal scroller (like customer cards). */
export function UseCaseCards() {
  return (
    <div className="-mx-6 flex snap-x snap-mandatory gap-4 overflow-x-auto px-6 pb-4 [scrollbar-width:thin]">
      {CASES.map((c) => (
        <article key={c.title} className="bg-card w-[19rem] shrink-0 snap-start overflow-hidden rounded-2xl border sm:w-[22rem]">
          <div className="relative h-56">
            <Image src={c.photo} alt={c.alt} fill sizes="352px" className="object-cover" />
            <div className="absolute inset-0 bg-gradient-to-t from-black/40 to-transparent" aria-hidden />
            {/* Mini sidebar */}
            <div className="bg-background/95 text-foreground absolute bottom-3 left-3 w-48 rounded-lg border p-2 text-[11px] shadow-lg" aria-hidden>
              <div className="flex items-center gap-1.5 px-1 pb-1.5 font-semibold">
                <LogoMark className="size-4" /> {c.workspace}
              </div>
              <span className="bg-muted flex items-center gap-1.5 rounded px-1.5 py-1 font-medium">
                <MessageSquare className="size-3" /> Chat
              </span>
              {c.items.map(({ icon: Icon, label }) => (
                <span key={label} className="text-muted-foreground flex items-center gap-1.5 truncate px-1.5 py-1">
                  <Icon className="size-3 shrink-0" /> {label}
                </span>
              ))}
            </div>
          </div>
          <div className="p-5">
            <h3 className="font-semibold">{c.title}</h3>
            <p className="text-muted-foreground mt-1 text-sm">{c.text}</p>
          </div>
        </article>
      ))}
    </div>
  );
}
