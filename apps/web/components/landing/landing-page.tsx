import {
  ArrowRight,
  FileSearch,
  Layers,
  Lock,
  MessageSquareQuote,
  Search,
  ShieldCheck,
  Upload,
  Users,
  type LucideIcon,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";

import { Logo } from "@/components/brand/logo";
import { Reveal } from "@/components/landing/reveal";
import { SiteHeader } from "@/components/landing/site-header";
import { Button } from "@/components/ui/button";

// Soft, low-saturation tints (one per card), in the spirit of Notion's colour palette.
const TONES = {
  blue: { card: "bg-sky-50 dark:bg-sky-950/30", icon: "bg-sky-100 text-sky-700 dark:bg-sky-900/50 dark:text-sky-300" },
  amber: { card: "bg-amber-50 dark:bg-amber-950/25", icon: "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300" },
  rose: { card: "bg-rose-50 dark:bg-rose-950/25", icon: "bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300" },
  green: { card: "bg-emerald-50 dark:bg-emerald-950/25", icon: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300" },
  violet: { card: "bg-violet-50 dark:bg-violet-950/25", icon: "bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300" },
  stone: { card: "bg-stone-100/70 dark:bg-stone-900/50", icon: "bg-stone-200 text-stone-700 dark:bg-stone-800 dark:text-stone-300" },
} as const;

const FEATURES: { icon: LucideIcon; title: string; text: string; tone: keyof typeof TONES }[] = [
  {
    icon: Layers,
    title: "Bring your sources together",
    text: "PDFs, Word files, text and Markdown, web pages and YouTube videos, read and indexed in seconds.",
    tone: "blue",
  },
  {
    icon: MessageSquareQuote,
    title: "Every claim is cited",
    text: "Answers come with numbered citations to the passages they were written from.",
    tone: "amber",
  },
  {
    icon: FileSearch,
    title: "Open the exact source",
    text: "A citation opens the PDF at the right page with the sentence highlighted, or a video at the right moment.",
    tone: "rose",
  },
  {
    icon: Search,
    title: "Search that understands",
    text: "Meaning-based and keyword search work together, so questions find the passage even when the words differ.",
    tone: "green",
  },
  {
    icon: ShieldCheck,
    title: "No guessing",
    text: "Elucen answers only from your sources. When they don't cover a question, it says so.",
    tone: "violet",
  },
  {
    icon: Users,
    title: "Shared workspaces",
    text: "Invite your team as owners, admins, editors or viewers. Each workspace keeps its knowledge separate.",
    tone: "stone",
  },
];

const STEPS = [
  { icon: Upload, title: "Add sources", text: "Upload documents or paste a link. Elucen reads and indexes each one." },
  { icon: MessageSquareQuote, title: "Ask a question", text: "Ask in plain language and follow up as you would with a colleague." },
  { icon: FileSearch, title: "Check the citation", text: "Open any citation to see the original passage, highlighted in place." },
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

export function LandingPage() {
  return (
    <div className="bg-background text-foreground min-h-svh">
      <SiteHeader />

      <main>
        {/* Hero */}
        <section className="mx-auto max-w-6xl px-6 pt-36 pb-20 text-center md:pt-44">
          <Reveal>
            <h1 className="mx-auto max-w-4xl text-5xl leading-[1.02] font-bold tracking-[-0.035em] text-balance sm:text-6xl md:text-[5rem]">
              Your documents,
              <br />
              answered.
            </h1>
          </Reveal>
          <Reveal delay={80}>
            <p className="text-muted-foreground mx-auto mt-6 max-w-xl text-lg leading-relaxed md:text-xl">
              Ask questions across your PDFs, docs, web pages and videos. Every answer shows the exact page it came from.
            </p>
          </Reveal>
          <Reveal delay={140}>
            <div className="mt-9 flex flex-wrap items-center justify-center gap-x-6 gap-y-3">
              <Button asChild size="lg" className="h-11 rounded-lg px-6 text-[15px]">
                <Link href="/sign-up">Get Elucen free</Link>
              </Button>
              <Link href="#how-it-works" className="text-primary inline-flex items-center gap-1 text-[15px] font-medium hover:underline hover:underline-offset-4">
                See how it works <ArrowRight className="size-4" aria-hidden />
              </Link>
            </div>
          </Reveal>

          <Reveal delay={220} className="mt-16">
            <div className="relative mx-auto aspect-[16/8] max-w-5xl overflow-hidden rounded-2xl border bg-[#f7f6f3] dark:bg-zinc-900">
              <Image
                src="/photos/hero.webp"
                alt="A woman researching on a laptop at her desk"
                fill
                priority
                sizes="(min-width: 1024px) 1024px, 100vw"
                className="object-cover object-[50%_35%]"
              />
            </div>
          </Reveal>
        </section>

        {/* Supported sources */}
        <section className="border-y" aria-label="Supported sources">
          <div className="text-muted-foreground mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-x-8 gap-y-2 px-6 py-6 text-sm">
            <span className="text-foreground font-medium">Works with</span>
            <span>PDF</span>
            <span>Word</span>
            <span>Markdown and text</span>
            <span>Web pages</span>
            <span>YouTube</span>
          </div>
        </section>

        {/* Features */}
        <section id="features" className="mx-auto max-w-6xl scroll-mt-24 px-6 py-28">
          <Reveal>
            <div className="mx-auto max-w-2xl text-center">
              <h2 className="text-4xl font-bold tracking-[-0.03em] sm:text-5xl">Built so you can trust the answer</h2>
              <p className="text-muted-foreground mt-4 text-lg">
                One rule runs through all of Elucen: you can always see where an answer came from.
              </p>
            </div>
          </Reveal>
          <div className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map(({ icon: Icon, title, text, tone }, i) => (
              <Reveal key={title} delay={i * 50}>
                <div className={`h-full rounded-2xl p-7 ${TONES[tone].card}`}>
                  <span className={`grid size-10 place-items-center rounded-lg ${TONES[tone].icon}`}>
                    <Icon className="size-5" aria-hidden />
                  </span>
                  <h3 className="mt-5 text-lg font-semibold tracking-tight">{title}</h3>
                  <p className="text-muted-foreground mt-2 text-[15px] leading-relaxed">{text}</p>
                </div>
              </Reveal>
            ))}
          </div>
        </section>

        {/* How it works */}
        <section id="how-it-works" className="scroll-mt-16 border-y bg-[#f7f6f3] dark:bg-zinc-900/60">
          <div className="mx-auto grid max-w-6xl items-center gap-14 px-6 py-28 lg:grid-cols-2">
            <div>
              <Reveal>
                <h2 className="text-4xl font-bold tracking-[-0.03em] sm:text-5xl">How it works</h2>
              </Reveal>
              <ol className="mt-10 grid gap-8">
                {STEPS.map(({ icon: Icon, title, text }, i) => (
                  <Reveal key={title} delay={i * 80}>
                    <li className="flex gap-5">
                      <span className="bg-background grid size-10 shrink-0 place-items-center rounded-lg border text-sm font-semibold tabular-nums">
                        {i + 1}
                      </span>
                      <div>
                        <h3 className="flex items-center gap-2 font-semibold">
                          <Icon className="text-muted-foreground size-4" aria-hidden /> {title}
                        </h3>
                        <p className="text-muted-foreground mt-1.5 leading-relaxed">{text}</p>
                      </div>
                    </li>
                  </Reveal>
                ))}
              </ol>
            </div>
            <Reveal delay={120}>
              <div className="relative aspect-[4/3] overflow-hidden rounded-2xl border">
                <Image
                  src="/photos/reading.webp"
                  alt="A person reading a printed report at a table"
                  fill
                  sizes="(min-width: 1024px) 560px, 100vw"
                  className="object-cover"
                />
              </div>
            </Reveal>
          </div>
        </section>

        {/* Privacy */}
        <section className="mx-auto max-w-6xl px-6 py-28">
          <div className="grid gap-12 lg:grid-cols-[1fr_1.5fr]">
            <Reveal>
              <div>
                <Lock className="size-5" aria-hidden />
                <h2 className="mt-4 text-3xl font-semibold tracking-tight">Private by default</h2>
                <p className="text-muted-foreground mt-4 leading-relaxed">
                  Your documents are only visible to the people you invite, and access is checked on every request.
                </p>
              </div>
            </Reveal>
            <dl className="grid gap-x-10 gap-y-8 sm:grid-cols-2">
              {[
                ["Workspace isolation", "Each workspace's sources, conversations and members are kept separate."],
                ["Roles and permissions", "Owners, admins, editors and viewers, enforced by the server."],
                ["Documents are data", "Instructions hidden inside documents are ignored when answering."],
                ["Secure accounts", "Email verification, short-lived access tokens and password reset."],
              ].map(([title, text], i) => (
                <Reveal key={title} delay={i * 50}>
                  <div className="border-t pt-5">
                    <dt className="font-semibold">{title}</dt>
                    <dd className="text-muted-foreground mt-2 text-sm leading-relaxed">{text}</dd>
                  </div>
                </Reveal>
              ))}
            </dl>
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" className="border-t">
          <div className="mx-auto grid max-w-6xl gap-12 px-6 py-28 lg:grid-cols-[1fr_1.5fr]">
            <Reveal>
              <h2 className="text-3xl font-semibold tracking-tight">Frequently asked questions</h2>
            </Reveal>
            <div className="divide-y border-y">
              {FAQ.map(({ q, a }) => (
                <details key={q} className="group py-5 [&_summary::-webkit-details-marker]:hidden">
                  <summary className="flex cursor-pointer items-center justify-between gap-6 font-medium">
                    {q}
                    <span className="text-muted-foreground text-xl leading-none transition-transform group-open:rotate-45" aria-hidden>
                      +
                    </span>
                  </summary>
                  <p className="text-muted-foreground mt-3 leading-relaxed">{a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* Call to action */}
        <section className="border-t">
          <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-8 px-6 py-20 md:flex-row md:items-center">
            <div>
              <h2 className="text-3xl font-semibold tracking-tight">Start with your first document</h2>
              <p className="text-muted-foreground mt-3">Create a workspace and ask a question in about a minute.</p>
            </div>
            <Button asChild size="lg" className="h-11 px-6">
              <Link href="/sign-up">
                Get started <ArrowRight className="size-4" aria-hidden />
              </Link>
            </Button>
          </div>
        </section>
      </main>

      <footer className="border-t">
        <div className="text-muted-foreground mx-auto flex max-w-6xl flex-col gap-6 px-6 py-10 text-sm sm:flex-row sm:items-center sm:justify-between">
          <Logo />
          <nav className="flex flex-wrap gap-6" aria-label="Footer">
            <a href="#features" className="hover:text-foreground">Features</a>
            <a href="#how-it-works" className="hover:text-foreground">How it works</a>
            <a href="#faq" className="hover:text-foreground">FAQ</a>
            <Link href="/sign-in" className="hover:text-foreground">Sign in</Link>
          </nav>
          <p>© {new Date().getFullYear()} Elucen · Photos from Unsplash</p>
        </div>
      </footer>
    </div>
  );
}
