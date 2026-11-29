import {
  AlignLeft,
  ArrowRight,
  FileText,
  FileType2,
  Globe,
  Hash,
  MessageSquare,
  PlayCircle,
  Quote,
  Upload,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";

import { Logo } from "@/components/brand/logo";
import { FeatureTabs } from "@/components/landing/feature-tabs";
import { HeroDemo } from "@/components/landing/hero-demo";
import { KnowledgeHub } from "@/components/landing/knowledge-hub";
import { PhotoBackdrop } from "@/components/landing/photo-backdrop";
import { Reveal } from "@/components/landing/reveal";
import { SiteHeader } from "@/components/landing/site-header";
import { UseCaseCards } from "@/components/landing/use-case-cards";
import { Button } from "@/components/ui/button";

const SOURCE_TILES: { icon: LucideIcon; label: string }[] = [
  { icon: FileText, label: "PDF" },
  { icon: FileType2, label: "Word" },
  { icon: Hash, label: "Markdown" },
  { icon: AlignLeft, label: "Plain text" },
  { icon: Globe, label: "Web pages" },
  { icon: PlayCircle, label: "YouTube" },
];

const POINTS: { icon: LucideIcon; title: string; text: string }[] = [
  {
    icon: Upload,
    title: "Drop it in",
    text: "Upload files up to 50 MB or paste a link. A live progress bar shows each source being read and indexed.",
  },
  {
    icon: MessageSquare,
    title: "Ask in plain language",
    text: "Ask a question and follow up naturally. Elucen finds the right passages, even when the words differ.",
  },
  {
    icon: Quote,
    title: "See the evidence",
    text: "Every claim links to its passage. One click opens the original, highlighted at the right page.",
  },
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

function Point({ icon: Icon, step, title, text }: { icon: LucideIcon; step: number; title: string; text: string }) {
  return (
    <div className="group h-full p-8">
      <div className="flex items-center justify-between">
        <span className="bg-muted/60 grid size-10 place-items-center rounded-xl border transition-transform duration-300 group-hover:-translate-y-0.5">
          <Icon className="text-foreground/80 size-[18px]" strokeWidth={1.75} aria-hidden />
        </span>
        <span className="text-muted-foreground font-mono text-xs tabular-nums">0{step}</span>
      </div>
      <h3 className="mt-6 text-lg font-semibold tracking-tight">{title}</h3>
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

          {/* Live product demo */}
          <Reveal delay={220} className="mx-auto mt-16 max-w-6xl">
            <HeroDemo />
          </Reveal>
        </section>

        {/* ---------------------------------------------------------------- sources */}
        <section className="mx-auto max-w-6xl px-6 py-28">
          <SectionTitle title="Reads the sources you already have" />
          <div role="list" className="mt-12 flex flex-wrap justify-center gap-2.5" aria-label="Supported sources">
            {SOURCE_TILES.map(({ icon: Icon, label }, i) => (
              <Reveal key={label} delay={60 + i * 60}>
                <div role="listitem" className="hover:border-foreground/25 flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-medium transition-colors">
                  <Icon className="text-muted-foreground size-4" strokeWidth={1.75} aria-hidden />
                  {label}
                </div>
              </Reveal>
            ))}
          </div>
          <div className="mt-20 grid gap-px overflow-hidden rounded-2xl border bg-border md:grid-cols-3">
            {POINTS.map(({ icon, title, text }, i) => (
              <Reveal key={title} delay={i * 80} className="bg-background h-full">
                <Point icon={icon} step={i + 1} title={title} text={text} />
              </Reveal>
            ))}
          </div>
        </section>

        {/* ---------------------------------------------------------------- one place */}
        <section id="how-it-works" className="scroll-mt-16 border-y bg-[#f7f6f3] dark:bg-zinc-900/60">
          <div className="mx-auto grid max-w-6xl items-center gap-14 px-6 py-28 lg:grid-cols-2">
            <div>
              <SectionTitle
                align="left"
                title="All your knowledge, in one place"
                text="Every source feeds one workspace, and everyone on the team asks the same sources."
              />
              <ol className="mt-10 grid gap-6">
                {[
                  ["Add once", "Upload a file or paste a link. Elucen reads it, splits it into passages and indexes it."],
                  ["Ask anything", "Anyone in the workspace can ask in plain language and follow up naturally."],
                  ["Check everything", "Each answer links to the passages it came from, so nothing rests on trust."],
                ].map(([title, text], i) => (
                  <Reveal key={title} delay={i * 80}>
                    <li className="flex gap-4">
                      <span className="text-muted-foreground w-6 shrink-0 pt-0.5 font-mono text-sm tabular-nums">0{i + 1}</span>
                      <div>
                        <p className="font-semibold">{title}</p>
                        <p className="text-muted-foreground mt-1 leading-relaxed">{text}</p>
                      </div>
                    </li>
                  </Reveal>
                ))}
              </ol>
            </div>
            <Reveal delay={120}>
              <div className="relative overflow-hidden rounded-[1.75rem] p-5 sm:p-10">
                <PhotoBackdrop src="/photos/watercolor.webp" overlay="bg-white/0 dark:bg-black/50" />
                <div className="relative">
                  <KnowledgeHub />
                </div>
              </div>
            </Reveal>
          </div>
        </section>

        {/* ---------------------------------------------------------------- trust */}
        <section id="features" className="mx-auto max-w-6xl scroll-mt-24 px-6 py-28">
          <SectionTitle title="Answers you can actually trust" text="Elucen is built so you never have to take an answer on faith." />
          <Reveal delay={100} className="mt-16">
            <FeatureTabs />
          </Reveal>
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
        <section className="border-t px-6 py-20">
          <Reveal className="mx-auto max-w-6xl">
            <div className="relative overflow-hidden rounded-[1.75rem] px-6 py-24 text-center text-white sm:py-32">
              <PhotoBackdrop src="/photos/fog.webp" position="center 40%" overlay="bg-gradient-to-b from-black/45 via-black/30 to-black/55" />
              <div className="relative">
                <h2 className="mx-auto max-w-3xl text-4xl leading-[1.05] font-bold tracking-[-0.035em] text-balance sm:text-6xl">
                  Know where it says so.
                </h2>
                <p className="mx-auto mt-5 max-w-md text-lg text-white/80">Bring your sources. Get answers you can check.</p>
                <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
                  <Button asChild size="lg" className="h-11 rounded-lg bg-white px-6 text-[15px] text-zinc-900 hover:bg-white/90">
                    <Link href="/sign-up">Get Elucen free</Link>
                  </Button>
                  <Button asChild size="lg" variant="ghost" className="h-11 rounded-lg bg-white/10 px-6 text-[15px] text-white backdrop-blur-sm hover:bg-white/20 hover:text-white">
                    <Link href="/sign-in">Sign in</Link>
                  </Button>
                </div>
              </div>
            </div>
          </Reveal>
          <figure className="text-muted-foreground mx-auto mt-14 max-w-xl text-center">
            <blockquote className="text-[17px] leading-relaxed italic">
              &ldquo;Knowledge is of two kinds. We know a subject ourselves, or we know where we can find information upon it.&rdquo;
            </blockquote>
            <figcaption className="mt-3 text-sm">Samuel Johnson</figcaption>
          </figure>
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
