import {
  ArrowRight,
  FileText,
  FileType2,
  Globe,
  Hash,
  PlayCircle,
  ShieldCheck,
  Users,
  type LucideIcon,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";

import { Logo, LogoMark } from "@/components/brand/logo";
import { KnowledgeHub } from "@/components/landing/knowledge-hub";
import { ProductWindow } from "@/components/landing/product-window";
import { Reveal } from "@/components/landing/reveal";
import { SiteHeader } from "@/components/landing/site-header";
import { UseCaseCards } from "@/components/landing/use-case-cards";
import { Button } from "@/components/ui/button";

const SOURCE_TILES: { icon: LucideIcon; label: string; tone: string }[] = [
  { icon: FileText, label: "PDF", tone: "text-red-500" },
  { icon: FileType2, label: "Word", tone: "text-blue-600" },
  { icon: Hash, label: "Markdown", tone: "text-stone-600 dark:text-stone-300" },
  { icon: FileText, label: "Text", tone: "text-stone-600 dark:text-stone-300" },
  { icon: Globe, label: "Web pages", tone: "text-emerald-600" },
  { icon: PlayCircle, label: "YouTube", tone: "text-rose-600" },
];

const FAQ = [
  {
    q: "Where do the answers come from?",
    a: "Only from the sources in your workspace. Elucen finds the most relevant passages, writes an answer from them and cites each claim. If your sources don't cover the question, it says so instead of guessing.",
  },
  {
    q: "What can I add as a source?",
    a: "PDF, Word (.docx), plain text and Markdown files up to 50 MB, web pages, and YouTube videos that have captions.",
  },
  {
    q: "Who can see my workspace?",
    a: "Only the people you invite. Each member has a role, and conversations are private to the person who started them.",
  },
  {
    q: "Can I check where an answer came from?",
    a: "Yes. Hover a citation to preview the passage, or click it to open the source at the exact page, section or timestamp.",
  },
];

function SectionTitle({ title, text, align = "center" }: { title: string; text?: string; align?: "center" | "left" }) {
  return (
    <Reveal>
      <div className={align === "center" ? "mx-auto max-w-2xl text-center" : "max-w-2xl"}>
        <h2 className="text-4xl leading-[1.08] font-bold tracking-[-0.03em] text-balance sm:text-5xl">{title}</h2>
        {text && <p className="text-muted-foreground mt-4 text-lg leading-relaxed text-balance">{text}</p>}
      </div>
    </Reveal>
  );
}

function Point({ title, text }: { title: string; text: string }) {
  return (
    <div>
      <h3 className="text-lg font-semibold tracking-tight">{title}</h3>
      <p className="text-muted-foreground mt-2 leading-relaxed">{text}</p>
    </div>
  );
}

export function LandingPage() {
  return (
    <div className="bg-background text-foreground min-h-svh">
      <SiteHeader />

      <main>
        {/* ---------------------------------------------------------------- hero */}
        <section className="px-6 pt-36 text-center md:pt-44">
          <Reveal>
            <h1 className="mx-auto max-w-4xl text-5xl leading-[1.02] font-bold tracking-[-0.035em] text-balance sm:text-6xl md:text-[5.25rem]">
              Your documents, answered.
            </h1>
          </Reveal>
          <Reveal delay={80}>
            <p className="text-muted-foreground mx-auto mt-6 max-w-xl text-lg leading-relaxed md:text-xl">
              Elucen reads your PDFs, docs, web pages and videos, then answers questions with the exact page every claim came
              from.
            </p>
          </Reveal>
          <Reveal delay={140}>
            <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
              <Button asChild size="lg" className="h-11 rounded-lg px-6 text-[15px]">
                <Link href="/sign-up">Get Elucen free</Link>
              </Button>
              <Button asChild size="lg" variant="secondary" className="h-11 rounded-lg px-6 text-[15px]">
                <a href="#how-it-works">See how it works</a>
              </Button>
            </div>
          </Reveal>

          {/* Product window over a wallpaper photo */}
          <Reveal delay={220} className="mx-auto mt-16 max-w-6xl">
            <div className="relative overflow-hidden rounded-2xl px-4 pt-10 pb-0 sm:px-12 sm:pt-16">
              <Image
                src="/photos/library.webp"
                alt=""
                fill
                priority
                sizes="(min-width: 1152px) 1152px, 100vw"
                className="object-cover"
              />
              <div className="absolute inset-0 bg-zinc-900/35" aria-hidden />
              <div className="relative translate-y-2">
                <ProductWindow />
              </div>
            </div>
          </Reveal>
        </section>

        {/* ---------------------------------------------------------------- sources */}
        <section className="mx-auto max-w-6xl px-6 py-28">
          <SectionTitle title="Reads the sources you already have" />
          <Reveal delay={80}>
            <ul className="mt-12 flex flex-wrap justify-center gap-3" aria-label="Supported sources">
              {SOURCE_TILES.map(({ icon: Icon, label, tone }) => (
                <li key={label} className="bg-card flex w-28 flex-col items-center gap-2.5 rounded-2xl border py-5 shadow-sm">
                  <span className="bg-muted grid size-11 place-items-center rounded-full">
                    <Icon className={`size-5 ${tone}`} aria-hidden />
                  </span>
                  <span className="text-sm font-medium">{label}</span>
                </li>
              ))}
            </ul>
          </Reveal>
          <div className="mt-16 grid gap-10 md:grid-cols-3">
            <Reveal><Point title="Drop it in" text="Upload files up to 50 MB or paste a link. A live progress bar shows each source being read and indexed." /></Reveal>
            <Reveal delay={80}><Point title="Ask in plain language" text="Ask a question and follow up naturally. Elucen finds the right passages, even when the words differ." /></Reveal>
            <Reveal delay={160}><Point title="See the evidence" text="Every claim links to its passage. One click opens the original, highlighted at the right page." /></Reveal>
          </div>
        </section>

        {/* ---------------------------------------------------------------- one place */}
        <section id="how-it-works" className="scroll-mt-16 border-y bg-[#f7f6f3] dark:bg-zinc-900/60">
          <div className="mx-auto max-w-6xl px-6 py-28">
            <SectionTitle
              title="All your knowledge, in one place"
              text="Every source feeds one workspace. Every team asks the same sources and gets answers they can check."
            />
            <Reveal delay={100} className="mt-16">
              <KnowledgeHub />
            </Reveal>
          </div>
        </section>

        {/* ---------------------------------------------------------------- trust */}
        <section id="features" className="mx-auto max-w-6xl scroll-mt-24 px-6 py-28">
          <SectionTitle title="Answers you can actually trust" text="Elucen is built so you never have to take an answer on faith." />
          <div className="mt-16 grid gap-5 md:grid-cols-3">
            <Reveal>
              <div className="bg-card flex h-full flex-col overflow-hidden rounded-2xl border">
                <div className="bg-muted/50 flex-1 border-b p-6">
                  <div className="bg-background rounded-lg border p-4 text-[13px] leading-relaxed shadow-sm">
                    Most new seats came from operations teams.{" "}
                    <mark className="rounded-sm bg-amber-200/80 px-0.5 dark:bg-amber-400/30 dark:text-zinc-100">
                      Mid-sized teams grew fastest, up 38%.
                    </mark>
                    <span className="text-muted-foreground mt-3 flex items-center gap-1.5 text-xs">
                      <FileText className="size-3 text-red-500" aria-hidden /> Market report · p. 14
                    </span>
                  </div>
                </div>
                <div className="p-6">
                  <h3 className="text-lg font-semibold tracking-tight">The exact sentence</h3>
                  <p className="text-muted-foreground mt-2 text-[15px] leading-relaxed">
                    Citations open the PDF at the right page with the supporting sentence highlighted, or a video at the right moment.
                  </p>
                </div>
              </div>
            </Reveal>
            <Reveal delay={80}>
              <div className="bg-card flex h-full flex-col overflow-hidden rounded-2xl border">
                <div className="bg-muted/50 flex-1 border-b p-6">
                  <div className="flex gap-2.5">
                    <LogoMark className="size-6" />
                    <p className="bg-background rounded-lg rounded-tl-sm border px-3.5 py-2.5 text-[13px] leading-relaxed shadow-sm">
                      I couldn&apos;t find this in your sources. A report covering 2024 pricing would let me answer.
                    </p>
                  </div>
                </div>
                <div className="p-6">
                  <h3 className="flex items-center gap-2 text-lg font-semibold tracking-tight">
                    <ShieldCheck className="size-4" aria-hidden /> No guessing
                  </h3>
                  <p className="text-muted-foreground mt-2 text-[15px] leading-relaxed">
                    Elucen answers only from your sources. When they don&apos;t cover a question, it says so and suggests what to add.
                  </p>
                </div>
              </div>
            </Reveal>
            <Reveal delay={160}>
              <div className="bg-card flex h-full flex-col overflow-hidden rounded-2xl border">
                <div className="bg-muted/50 flex-1 border-b p-6">
                  <ul className="bg-background divide-y rounded-lg border text-[13px] shadow-sm">
                    {[
                      ["Priya", "Owner"],
                      ["Daniel", "Admin"],
                      ["Mei", "Editor"],
                      ["Sam", "Viewer"],
                    ].map(([name, role]) => (
                      <li key={name} className="flex items-center gap-2.5 px-3.5 py-2">
                        <span className="bg-muted grid size-6 place-items-center rounded-full text-[10px] font-semibold">{name!.slice(0, 1)}</span>
                        {name}
                        <span className="text-muted-foreground bg-muted ml-auto rounded px-1.5 py-0.5 text-[11px]">{role}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="p-6">
                  <h3 className="flex items-center gap-2 text-lg font-semibold tracking-tight">
                    <Users className="size-4" aria-hidden /> Private, shared workspaces
                  </h3>
                  <p className="text-muted-foreground mt-2 text-[15px] leading-relaxed">
                    Invite your team with roles. Only members see a workspace, and access is checked on every request.
                  </p>
                </div>
              </div>
            </Reveal>
          </div>
        </section>

        {/* ---------------------------------------------------------------- who it's for */}
        <section id="use-cases" className="border-t">
          <div className="mx-auto max-w-6xl px-6 py-28">
            <div className="flex flex-wrap items-end justify-between gap-6">
              <SectionTitle title="Made for people who read to decide" align="left" />
              <Reveal>
                <Link href="/sign-up" className="inline-flex items-center gap-1 text-[15px] font-medium hover:underline hover:underline-offset-4">
                  Create a workspace <ArrowRight className="size-4" aria-hidden />
                </Link>
              </Reveal>
            </div>
            <Reveal delay={80} className="mt-12">
              <UseCaseCards />
            </Reveal>
          </div>
        </section>

        {/* ---------------------------------------------------------------- FAQ */}
        <section id="faq" className="border-t">
          <div className="mx-auto grid max-w-6xl gap-12 px-6 py-28 lg:grid-cols-[1fr_1.5fr]">
            <Reveal>
              <h2 className="text-4xl font-bold tracking-[-0.03em]">Questions</h2>
            </Reveal>
            <div className="divide-y border-y">
              {FAQ.map(({ q, a }) => (
                <details key={q} className="group py-5 [&_summary::-webkit-details-marker]:hidden">
                  <summary className="flex cursor-pointer items-center justify-between gap-6 text-[17px] font-medium">
                    {q}
                    <span className="text-muted-foreground text-2xl leading-none transition-transform group-open:rotate-45" aria-hidden>
                      +
                    </span>
                  </summary>
                  <p className="text-muted-foreground mt-3 leading-relaxed">{a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* ---------------------------------------------------------------- closing */}
        <section className="border-t bg-[#f7f6f3] px-6 py-28 text-center dark:bg-zinc-900/60">
          <Reveal>
            <LogoMark className="mx-auto size-14" />
            <h2 className="mx-auto mt-8 max-w-3xl text-4xl leading-[1.05] font-bold tracking-[-0.035em] text-balance sm:text-6xl">
              Know where it says so.
            </h2>
            <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
              <Button asChild size="lg" className="h-11 rounded-lg px-6 text-[15px]">
                <Link href="/sign-up">Get Elucen free</Link>
              </Button>
              <Button asChild size="lg" variant="secondary" className="h-11 rounded-lg px-6 text-[15px]">
                <Link href="/sign-in">Sign in</Link>
              </Button>
            </div>
            <figure className="text-muted-foreground mx-auto mt-14 max-w-xl">
              <blockquote className="text-[17px] leading-relaxed italic">
                &ldquo;Knowledge is of two kinds. We know a subject ourselves, or we know where we can find information upon it.&rdquo;
              </blockquote>
              <figcaption className="mt-3 text-sm">Samuel Johnson</figcaption>
            </figure>
          </Reveal>
        </section>
      </main>

      <footer className="border-t">
        <div className="mx-auto grid max-w-6xl gap-10 px-6 py-14 sm:grid-cols-2 lg:grid-cols-[1.6fr_1fr_1fr_1fr]">
          <div>
            <Logo />
            <p className="text-muted-foreground mt-4 max-w-xs text-sm leading-relaxed">
              Answers from your own sources, with a citation for every claim.
            </p>
          </div>
          {[
            { title: "Product", links: [["Features", "#features"], ["How it works", "#how-it-works"], ["Who it's for", "#use-cases"]] },
            { title: "Account", links: [["Create account", "/sign-up"], ["Sign in", "/sign-in"], ["Forgot password", "/forgot-password"]] },
            { title: "Help", links: [["FAQ", "#faq"]] },
          ].map((col) => (
            <nav key={col.title} aria-label={col.title} className="grid content-start gap-2.5 text-sm">
              <span className="font-semibold">{col.title}</span>
              {col.links.map(([label, href]) =>
                href!.startsWith("#") ? (
                  <a key={label} href={href} className="text-muted-foreground hover:text-foreground">{label}</a>
                ) : (
                  <Link key={label} href={href!} className="text-muted-foreground hover:text-foreground">{label}</Link>
                ),
              )}
            </nav>
          ))}
        </div>
        <div className="text-muted-foreground mx-auto flex max-w-6xl flex-wrap justify-between gap-2 border-t px-6 py-6 text-xs">
          <span>© {new Date().getFullYear()} Elucen</span>
          <span>Photos from Unsplash</span>
        </div>
      </footer>
    </div>
  );
}
