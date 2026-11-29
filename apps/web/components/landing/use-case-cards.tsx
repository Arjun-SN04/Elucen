import Image from "next/image";

const CASES = [
  {
    photo: "/photos/review.webp",
    alt: "Two people reviewing printed documents at a table",
    title: "Policy and legal teams",
    text: "Find the clause, and see the page it's on.",
    tags: ["Contracts", "Policies"],
  },
  {
    photo: "/photos/team.webp",
    alt: "A team gathered around a laptop",
    title: "Product teams",
    text: "One place to ask about research, specs and decisions.",
    tags: ["Interviews", "Specs"],
  },
  {
    photo: "/photos/library.webp",
    alt: "A library with tall bookshelves",
    title: "Researchers",
    text: "Trace every finding back to the paper it came from.",
    tags: ["Papers", "Talks"],
  },
  {
    photo: "/photos/hero.webp",
    alt: "A student working on a laptop",
    title: "Students",
    text: "Study from your own readings and recorded lectures.",
    tags: ["Readings", "Lectures"],
  },
];

/** A clean 2×2 grid of photo cards with the text set on the image. */
export function UseCaseCards() {
  return (
    <div className="grid gap-5 sm:grid-cols-2">
      {CASES.map((c) => (
        <article key={c.title} className="group relative aspect-[4/3] overflow-hidden rounded-2xl">
          <Image
            src={c.photo}
            alt={c.alt}
            fill
            sizes="(min-width: 640px) 50vw, 100vw"
            className="object-cover transition-transform duration-700 ease-out group-hover:scale-[1.03]"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent" aria-hidden />
          <div className="absolute inset-x-0 bottom-0 p-6 text-white sm:p-7">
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
      ))}
    </div>
  );
}
