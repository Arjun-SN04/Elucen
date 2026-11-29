import Image from "next/image";

import { Reveal } from "@/components/landing/reveal";

const CASES = [
  {
    photo: "/photos/people-legal.webp",
    alt: "Two people reviewing and signing documents at a desk",
    title: "Policy and legal teams",
    text: "Find the clause, and see the page it's on.",
    tags: ["Contracts", "Policies"],
  },
  {
    photo: "/photos/people-product.webp",
    alt: "Two colleagues planning with sticky notes on a whiteboard",
    title: "Product teams",
    text: "One place to ask about research, specs and decisions.",
    tags: ["Interviews", "Specs"],
  },
  {
    photo: "/photos/people-research.webp",
    alt: "A scientist in a lab coat reading, pen in hand",
    title: "Researchers",
    text: "Trace every finding back to the paper it came from.",
    tags: ["Papers", "Talks"],
  },
  {
    photo: "/photos/people-study.webp",
    alt: "A student studying on a laptop in a library",
    title: "Students",
    text: "Study from your own readings and recorded lectures.",
    tags: ["Readings", "Lectures"],
  },
];

/** A clean 2×2 grid of photo cards with the text set on the image. */
export function UseCaseCards() {
  return (
    <div className="grid gap-5 sm:grid-cols-2">
      {CASES.map((c, i) => (
        <Reveal key={c.title} delay={(i % 2) * 120}>
        <article className="group relative aspect-[4/3] overflow-hidden rounded-2xl shadow-black/20 transition-[transform,box-shadow] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-1 hover:shadow-2xl">
          <Image
            src={c.photo}
            alt={c.alt}
            fill
            sizes="(min-width: 640px) 50vw, 100vw"
            style={{ objectPosition: (c as { position?: string }).position ?? "center" }}
            className="object-cover transition-transform duration-[1200ms] ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.06]"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent" aria-hidden />
          <div className="absolute inset-x-0 bottom-0 p-6 text-white transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:-translate-y-1 sm:p-7">
            <div className="flex gap-1.5">
              {c.tags.map((tag) => (
                <span key={tag} className="rounded-full bg-white/15 px-2.5 py-0.5 text-xs font-medium backdrop-blur-sm">
                  {tag}
                </span>
              ))}
            </div>
            <h3 className="mt-3 text-xl font-semibold tracking-tight">{c.title}</h3>
            <p className="mt-1 text-white/80">{c.text}</p>
          </div>
        </article>
        </Reveal>
      ))}
    </div>
  );
}
