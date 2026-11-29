import {
  ArrowRight,
  BookOpenCheck,
  FileSearch,
  FileText,
  Globe,
  Layers,
  Lock,
  MessageSquareQuote,
  MousePointerClick,
  PlayCircle,
  SearchCheck,
  ShieldCheck,
  Upload,
  Users,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";

import { Logo } from "@/components/brand/logo";
import { Reveal } from "@/components/landing/reveal";
import { Screenshot } from "@/components/landing/screenshot";
import { SiteHeader } from "@/components/landing/site-header";
import { Button } from "@/components/ui/button";

const FEATURES: { icon: LucideIcon; title: string; text: string }[] = [
  {
    icon: Layers,
    title: "Bring every source",
    text: "Upload PDFs, Word files, text and Markdown, or add web pages and YouTube videos. Each is read and indexed in seconds.",
  },
  {
    icon: MessageSquareQuote,
    title: "Answers with citations",
    text: "Every claim in an answer links to the passage it came from, so you can check it instead of trusting it.",
  },
  {
    icon: MousePointerClick,
    title: "Jump to the exact spot",
    text: "Click a citation to open the PDF at the right page with the sentence highlighted, or the video at the right moment.",
  },
  {
    icon: SearchCheck,
    title: "Search that understands",
    text: "Meaning-based and keyword search work together, so questions find the right passage even when the words differ.",
  },
  {
    icon: Users,
    title: "Built for teams",
    text: "Invite people to a workspace as owners, admins, editors or viewers. Each workspace keeps its knowledge separate.",
  },
  {
    icon: ShieldCheck,
    title: "Honest by design",
    text: "Elucen answers only from your sources. When they don't cover a question, it tells you instead of guessing.",
  },
];

const STEPS = [
  {
    icon: Upload,
    title: "Add your sources",
    text: "Drop in documents or paste a link. A live progress bar shows each source being read, split into passages and indexed.",
    shot: "sources",
    alt: "The Sources page listing a PDF guide, a Markdown file and a Wikipedia article, all ready",
  },
  {
    icon: MessageSquareQuote,
    title: "Ask in plain language",
    text: "Ask anything, follow up naturally, or start from questions Elucen suggests for each source.",
    shot: "chat",
    alt: "An answer about French press grind size with a numbered citation to page 2 of a PDF",
  },
  {
    icon: FileSearch,
    title: "Check the evidence",
    text: "Open any citation to see the original, scrolled to the passage and highlighted.",
    shot: "viewer",
    alt: "The cited PDF open at page 2 with the supporting sentence highlighted",
  },
];

const SOURCE_TYPES: { icon: LucideIcon; label: string }[] = [
  { icon: FileText, label: "PDF" },
  { icon: FileText, label: "Word" },
  { icon: FileText, label: "Markdown & text" },
  { icon: Globe, label: "Web pages" },
  { icon: PlayCircle, label: "YouTube" },
];

const FAQ = [
  {
    q: "Where do the answers come from?",
    a: "Only from the sources in your workspace. Elucen finds the most relevant passages, writes an answer from them, and cites each claim. If your sources don't cover the question, it says so.",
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
        <section className="relative overflow-hidden">
          <div className="bg-grid pointer-events-none absolute inset-0" aria-hidden />
          <div className="brand-glow pointer-events-none absolute top-0 left-1/2 size-[40rem] -translate-x-1/2 opacity-60" aria-hidden />
          <div className="relative mx-auto max-w-6xl px-6 pt-20 pb-16 text-center md:pt-28">
            <Reveal>
              <span className="bg-background/70 text-muted-foreground inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs backdrop-blur">
                <BookOpenCheck className="text-primary size-3.5" aria-hidden /> Answers you can verify
              </span>
            </Reveal>
            <Reveal delay={80}>
              <h1 className="mx-auto mt-6 max-w-3xl text-4xl leading-[1.1] font-semibold tracking-tight text-balance sm:text-5xl md:text-6xl">
                Ask your documents. <span className="brand-text">See the proof.</span>
              </h1>
            </Reveal>
            <Reveal delay={160}>
              <p className="text-muted-foreground mx-auto mt-6 max-w-2xl text-lg text-balance">
                Elucen turns your PDFs, documents, web pages and videos into a workspace you can question. Every answer
                cites the exact page, passage or moment it came from.
              </p>
            </Reveal>
            <Reveal delay={240}>
              <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
                <Button asChild size="lg" className="h-11 px-6">
                  <Link href="/sign-up">
                    Get started free <ArrowRight className="size-4" aria-hidden />
                  </Link>
                </Button>
                <Button asChild size="lg" variant="outline" className="h-11 px-6">
                  <a href="#how-it-works">See how it works</a>
                </Button>
              </div>
            </Reveal>
            <Reveal delay={320} className="mt-16">
              <div className="relative mx-auto max-w-5xl">
                <div className="brand-gradient absolute -inset-px rounded-xl opacity-30 blur-2xl" aria-hidden />
                <Screenshot
                  name="chat"
                  priority
                  alt="Elucen answering “What grind size should I use for a French press?” with a citation to page 2 of a PDF"
                  className="relative"
                />
              </div>
            </Reveal>
          </div>
        </section>

        {/* Source types */}
        <section className="border-y py-8" aria-label="Supported sources">
          <div className="text-muted-foreground mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-x-10 gap-y-4 px-6 text-sm">
            <span className="text-foreground font-medium">Works with</span>
            {SOURCE_TYPES.map(({ icon: Icon, label }) => (
              <span key={label} className="flex items-center gap-2">
                <Icon className="size-4" aria-hidden /> {label}
              </span>
            ))}
          </div>
        </section>

        {/* Features */}
        <section id="features" className="mx-auto max-w-6xl scroll-mt-20 px-6 py-24">
          <Reveal>
            <div className="mx-auto max-w-2xl text-center">
              <p className="text-primary text-sm font-medium">Features</p>
              <h2 className="mt-3 text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
                Everything you need to trust an answer
              </h2>
              <p className="text-muted-foreground mt-4 text-balance">
                Elucen is built around one idea: you should be able to check where every answer came from.
              </p>
            </div>
          </Reveal>
          <div className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map(({ icon: Icon, title, text }, i) => (
              <Reveal key={title} delay={i * 60}>
                <div className="group bg-card hover:border-primary/30 h-full rounded-2xl border p-6 transition-all hover:-translate-y-0.5 hover:shadow-lg">
                  <span className="bg-primary/10 text-primary ring-primary/15 grid size-10 place-items-center rounded-xl ring-1">
                    <Icon className="size-5" aria-hidden />
                  </span>
                  <h3 className="mt-5 font-semibold">{title}</h3>
                  <p className="text-muted-foreground mt-2 text-sm leading-relaxed">{text}</p>
                </div>
              </Reveal>
            ))}
          </div>
        </section>

        {/* How it works */}
        <section id="how-it-works" className="bg-muted/40 scroll-mt-16 border-y py-24">
          <div className="mx-auto max-w-6xl px-6">
            <Reveal>
              <div className="mx-auto max-w-2xl text-center">
                <p className="text-primary text-sm font-medium">How it works</p>
                <h2 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">From documents to verified answers</h2>
              </div>
            </Reveal>
            <div className="mt-16 grid gap-24">
              {STEPS.map(({ icon: Icon, title, text, shot, alt }, i) => (
                <div key={title} className="grid items-center gap-10 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:gap-14">
                  <Reveal className={i % 2 === 1 ? "lg:order-2" : undefined}>
                    <div>
                      <span className="text-muted-foreground font-mono text-sm">Step {i + 1}</span>
                      <h3 className="mt-3 flex items-center gap-3 text-2xl font-semibold tracking-tight">
                        <span className="brand-gradient grid size-9 place-items-center rounded-lg text-white">
                          <Icon className="size-4" aria-hidden />
                        </span>
                        {title}
                      </h3>
                      <p className="text-muted-foreground mt-4 leading-relaxed">{text}</p>
                    </div>
                  </Reveal>
                  <Reveal delay={120} className={i % 2 === 1 ? "lg:order-1" : undefined}>
                    <Screenshot name={shot} alt={alt} />
                  </Reveal>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Trust */}
        <section className="mx-auto max-w-6xl px-6 py-24">
          <Reveal>
            <div className="bg-card grid gap-8 rounded-3xl border p-8 md:grid-cols-3 md:p-12">
              <div className="md:col-span-1">
                <span className="brand-gradient grid size-11 place-items-center rounded-xl text-white">
                  <Lock className="size-5" aria-hidden />
                </span>
                <h2 className="mt-5 text-2xl font-semibold tracking-tight">Your knowledge stays yours</h2>
              </div>
              <ul className="text-muted-foreground grid gap-4 text-sm leading-relaxed md:col-span-2 md:grid-cols-2">
                <li><span className="text-foreground font-medium">Private workspaces.</span> Only members you invite can see a workspace&apos;s sources.</li>
                <li><span className="text-foreground font-medium">Roles and permissions.</span> Owners, admins, editors and viewers, enforced on every request.</li>
                <li><span className="text-foreground font-medium">Untrusted content stays data.</span> Instructions hidden inside documents are ignored when answering.</li>
                <li><span className="text-foreground font-medium">Email verification and secure sessions.</span> Short-lived access tokens and verified sign-ups.</li>
              </ul>
            </div>
          </Reveal>
        </section>

        {/* FAQ */}
        <section id="faq" className="mx-auto max-w-3xl scroll-mt-20 px-6 pb-24">
          <Reveal>
            <h2 className="text-center text-3xl font-semibold tracking-tight">Questions</h2>
          </Reveal>
          <div className="mt-10 grid gap-3">
            {FAQ.map(({ q, a }, i) => (
              <Reveal key={q} delay={i * 60}>
                <details className="group bg-card rounded-xl border px-5 py-4 [&_summary::-webkit-details-marker]:hidden">
                  <summary className="flex cursor-pointer items-center justify-between gap-4 font-medium">
                    {q}
                    <span className="text-muted-foreground text-xl leading-none transition-transform group-open:rotate-45" aria-hidden>
                      +
                    </span>
                  </summary>
                  <p className="text-muted-foreground mt-3 text-sm leading-relaxed">{a}</p>
                </details>
              </Reveal>
            ))}
          </div>
        </section>

        {/* Final call to action */}
        <section className="px-6 pb-24">
          <Reveal>
            <div className="relative mx-auto max-w-5xl overflow-hidden rounded-3xl bg-zinc-950 px-8 py-16 text-center text-zinc-50 md:px-16">
              <div className="bg-grid absolute inset-0 opacity-40 [--foreground:white]" aria-hidden />
              <div className="brand-glow absolute -top-32 left-1/2 size-[30rem] -translate-x-1/2" aria-hidden />
              <div className="relative">
                <h2 className="mx-auto max-w-xl text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
                  Stop searching. Start knowing where it says so.
                </h2>
                <p className="mx-auto mt-4 max-w-lg text-zinc-400">
                  Create a workspace, add your first source and ask a question in under a minute.
                </p>
                <Button asChild size="lg" className="mt-8 h-11 bg-white px-6 text-zinc-950 hover:bg-zinc-200">
                  <Link href="/sign-up">
                    Get started free <ArrowRight className="size-4" aria-hidden />
                  </Link>
                </Button>
              </div>
            </div>
          </Reveal>
        </section>
      </main>

      <footer className="border-t">
        <div className="text-muted-foreground mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-6 py-8 text-sm sm:flex-row">
          <Logo />
          <nav className="flex gap-6" aria-label="Footer">
            <a href="#features" className="hover:text-foreground">Features</a>
            <a href="#how-it-works" className="hover:text-foreground">How it works</a>
            <a href="#faq" className="hover:text-foreground">FAQ</a>
            <Link href="/sign-in" className="hover:text-foreground">Sign in</Link>
          </nav>
          <p>© {new Date().getFullYear()} Elucen</p>
        </div>
      </footer>
    </div>
  );
}
