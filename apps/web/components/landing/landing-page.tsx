import {
  ArrowRight,
  BookOpenCheck,
  Briefcase,
  CheckCircle2,
  FileSearch,
  FileText,
  GraduationCap,
  Lock,
  MessageSquareQuote,
  Microscope,
  MousePointerClick,
  Search,
  ShieldCheck,
  Upload,
  Users,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";

import { Logo, LogoMark } from "@/components/brand/logo";
import { HeroVisual } from "@/components/landing/hero-visual";
import { SourceMarquee } from "@/components/landing/marquee";
import { Reveal } from "@/components/landing/reveal";
import { RotatingWord } from "@/components/landing/rotating-word";
import { SiteHeader } from "@/components/landing/site-header";
import { Button } from "@/components/ui/button";

const STEPS = [
  {
    icon: Upload,
    title: "Add your sources",
    text: "Drop in PDFs and documents or paste a link. Elucen reads each one, splits it into passages and indexes it in seconds.",
  },
  {
    icon: MessageSquareQuote,
    title: "Ask in plain language",
    text: "Ask anything and follow up naturally. Elucen finds the right passages and writes an answer from them only.",
  },
  {
    icon: FileSearch,
    title: "Check the evidence",
    text: "Every claim carries a citation. Click it to open the original at the exact page, highlighted.",
  },
];

const USE_CASES = [
  { icon: GraduationCap, title: "Students", text: "Turn lecture notes, readings and papers into a study partner that shows its sources." },
  { icon: Microscope, title: "Researchers", text: "Search across papers and reports, and trace every finding back to the page." },
  { icon: Briefcase, title: "Teams", text: "Give everyone one place to ask about policies, manuals and project documents." },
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

function SectionHeading({ eyebrow, title, text }: { eyebrow: string; title: string; text?: string }) {
  return (
    <Reveal>
      <div className="mx-auto max-w-2xl text-center">
        <p className="text-primary text-sm font-semibold tracking-wide uppercase">{eyebrow}</p>
        <h2 className="mt-3 text-3xl font-semibold tracking-tight text-balance sm:text-[2.6rem] sm:leading-[1.15]">{title}</h2>
        {text && <p className="text-muted-foreground mt-4 text-lg text-balance">{text}</p>}
      </div>
    </Reveal>
  );
}

export function LandingPage() {
  return (
    <div className="bg-background text-foreground relative min-h-svh overflow-x-clip">
      <SiteHeader />

      <main>
        {/* ---------------------------------------------------------------- hero */}
        <section className="relative overflow-hidden pt-32 pb-24 md:pt-40">
          <div className="pointer-events-none absolute inset-0" aria-hidden>
            <div className="aurora -top-40 left-[8%] size-[34rem] bg-indigo-400/25 dark:bg-indigo-600/20" />
            <div className="aurora top-10 right-[2%] size-[30rem] bg-fuchsia-300/25 [animation-delay:-6s] dark:bg-fuchsia-600/15" />
            <div className="aurora top-80 left-[35%] size-[26rem] bg-violet-300/20 [animation-delay:-12s] dark:bg-violet-700/15" />
          </div>
          <div className="relative mx-auto grid max-w-6xl items-center gap-16 px-6 lg:grid-cols-[1.05fr_1fr]">
            <div className="text-center lg:text-left">
              <Reveal>
                <span className="bg-background/70 inline-flex items-center gap-2 rounded-full border py-1 pr-3 pl-1 text-sm shadow-sm backdrop-blur">
                  <span className="brand-gradient rounded-full px-2 py-0.5 text-xs font-medium text-white">New</span>
                  Answers you can verify, line by line
                </span>
              </Reveal>
              <Reveal delay={80}>
                <h1 className="mt-7 text-[2.6rem] leading-[1.05] font-semibold tracking-tight sm:text-6xl lg:text-[4.1rem]">
                  Ask your
                  <RotatingWord words={["documents", "PDFs", "web pages", "videos", "notes"]} className="block h-[1.15em]" />
                  anything.
                </h1>
              </Reveal>
              <Reveal delay={160}>
                <p className="text-muted-foreground mx-auto mt-7 max-w-xl text-lg leading-relaxed lg:mx-0">
                  Elucen turns your sources into a workspace you can question. Every answer cites the exact page, passage
                  or moment it came from, so you never have to take it on trust.
                </p>
              </Reveal>
              <Reveal delay={240}>
                <div className="mt-9 flex flex-wrap items-center justify-center gap-3 lg:justify-start">
                  <Button asChild size="lg" className="h-12 rounded-full px-7 text-base shadow-lg shadow-violet-500/20">
                    <Link href="/sign-up">
                      Start for free <ArrowRight className="size-4" aria-hidden />
                    </Link>
                  </Button>
                  <Button asChild size="lg" variant="outline" className="bg-background/60 h-12 rounded-full px-7 text-base backdrop-blur">
                    <a href="#how-it-works">How it works</a>
                  </Button>
                </div>
              </Reveal>
              <Reveal delay={320}>
                <ul className="text-muted-foreground mt-8 flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm lg:justify-start">
                  {["Cited answers", "PDFs, docs, web & video", "Private workspaces"].map((item) => (
                    <li key={item} className="flex items-center gap-1.5">
                      <CheckCircle2 className="size-4 text-emerald-500" aria-hidden /> {item}
                    </li>
                  ))}
                </ul>
              </Reveal>
            </div>
            <HeroVisual />
          </div>
        </section>

        {/* ---------------------------------------------------------------- sources strip */}
        <section className="border-y py-6" aria-label="Sources Elucen can read">
          <SourceMarquee />
        </section>

        {/* ---------------------------------------------------------------- features (bento) */}
        <section id="features" className="mx-auto max-w-6xl scroll-mt-24 px-6 py-28">
          <SectionHeading
            eyebrow="Features"
            title="Everything you need to trust an answer"
            text="Built around one idea: you should always be able to see where an answer came from."
          />
          <div className="mt-16 grid auto-rows-[minmax(16rem,auto)] gap-5 md:grid-cols-6">
            {/* Large photo card */}
            <Reveal className="md:col-span-4 md:row-span-2">
              <div className="group relative h-full min-h-[26rem] overflow-hidden rounded-3xl border">
                <Image
                  src="/photos/library.webp"
                  alt="A library with tall bookshelves and a spiral staircase"
                  fill
                  sizes="(min-width: 768px) 66vw, 100vw"
                  className="object-cover transition-transform duration-700 group-hover:scale-105"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-black/0" aria-hidden />
                <div className="absolute inset-x-0 bottom-0 p-8 text-white">
                  <span className="grid size-10 place-items-center rounded-xl bg-white/15 ring-1 ring-white/25 backdrop-blur">
                    <BookOpenCheck className="size-5" aria-hidden />
                  </span>
                  <h3 className="mt-4 text-2xl font-semibold tracking-tight">All your knowledge, one place</h3>
                  <p className="mt-2 max-w-md text-white/80">
                    PDFs, Word files, notes, web pages and YouTube videos, read and indexed in seconds with a live progress bar.
                  </p>
                </div>
              </div>
            </Reveal>

            {/* Citations card */}
            <Reveal delay={80} className="md:col-span-2">
              <div className="bg-card flex h-full flex-col rounded-3xl border p-6">
                <MousePointerClick className="text-primary size-6" aria-hidden />
                <h3 className="mt-4 text-lg font-semibold">Click any citation</h3>
                <p className="text-muted-foreground mt-2 text-sm leading-relaxed">
                  Open the source at the exact page or moment, with the sentence highlighted.
                </p>
                <div className="bg-muted/60 mt-auto rounded-xl border p-3 text-xs leading-relaxed">
                  …extracts flavour fastest at <span className="rounded bg-amber-300/60 px-0.5 dark:bg-amber-400/30">90 to 96 °C</span>
                  <span className="text-muted-foreground mt-2 flex items-center gap-1.5">
                    <FileText className="size-3 text-red-500" aria-hidden /> Brewing Guide · p. 3
                  </span>
                </div>
              </div>
            </Reveal>

            {/* Search card */}
            <Reveal delay={140} className="md:col-span-2">
              <div className="bg-card flex h-full flex-col rounded-3xl border p-6">
                <Search className="text-primary size-6" aria-hidden />
                <h3 className="mt-4 text-lg font-semibold">Search that understands</h3>
                <p className="text-muted-foreground mt-2 text-sm leading-relaxed">
                  Meaning-based and keyword search together find the right passage, even when the words differ.
                </p>
                <div className="mt-auto grid gap-1.5 pt-4">
                  {[92, 74, 58].map((w, i) => (
                    <div key={w} className="bg-muted h-2 overflow-hidden rounded-full">
                      <div className="brand-gradient h-full rounded-full" style={{ width: `${w}%`, opacity: 1 - i * 0.25 }} />
                    </div>
                  ))}
                </div>
              </div>
            </Reveal>

            {/* Honest answers */}
            <Reveal delay={80} className="md:col-span-3">
              <div className="bg-card flex h-full flex-col rounded-3xl border p-6">
                <ShieldCheck className="text-primary size-6" aria-hidden />
                <h3 className="mt-4 text-lg font-semibold">Honest when it doesn&apos;t know</h3>
                <p className="text-muted-foreground mt-2 text-sm leading-relaxed">
                  Elucen answers only from your sources. If they don&apos;t cover a question, it tells you, and suggests what to add.
                </p>
                <div className="mt-auto flex items-start gap-2.5 pt-5">
                  <LogoMark className="size-6" />
                  <p className="bg-muted/60 rounded-xl rounded-tl-sm border px-3 py-2 text-xs">
                    I couldn&apos;t find this in your sources. Adding a report that covers 2025 sales would let me answer.
                  </p>
                </div>
              </div>
            </Reveal>

            {/* Team photo card */}
            <Reveal delay={140} className="md:col-span-3">
              <div className="group relative h-full min-h-[16rem] overflow-hidden rounded-3xl border">
                <Image
                  src="/photos/team.webp"
                  alt="A team gathered around a laptop, smiling"
                  fill
                  sizes="(min-width: 768px) 50vw, 100vw"
                  className="object-cover transition-transform duration-700 group-hover:scale-105"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-black/0" aria-hidden />
                <div className="absolute inset-x-0 bottom-0 p-6 text-white">
                  <Users className="size-6" aria-hidden />
                  <h3 className="mt-3 text-lg font-semibold">Made for teams</h3>
                  <p className="mt-1 text-sm text-white/80">Invite people as owners, admins, editors or viewers.</p>
                </div>
              </div>
            </Reveal>
          </div>
        </section>

        {/* ---------------------------------------------------------------- how it works */}
        <section id="how-it-works" className="relative scroll-mt-24 overflow-hidden py-28">
          <div className="bg-muted/40 absolute inset-0 -skew-y-2" aria-hidden />
          <div className="relative mx-auto max-w-6xl px-6">
            <SectionHeading eyebrow="How it works" title="From documents to verified answers in three steps" />
            <div className="relative mt-16 grid gap-8 md:grid-cols-3">
              <div className="brand-gradient absolute top-7 right-[16%] left-[16%] hidden h-px opacity-40 md:block" aria-hidden />
              {STEPS.map(({ icon: Icon, title, text }, i) => (
                <Reveal key={title} delay={i * 120}>
                  <div className="relative text-center">
                    <span className="bg-background relative mx-auto grid size-14 place-items-center rounded-2xl border shadow-sm">
                      <Icon className="text-primary size-6" aria-hidden />
                      <span className="brand-gradient absolute -top-2 -right-2 grid size-6 place-items-center rounded-full text-xs font-semibold text-white">
                        {i + 1}
                      </span>
                    </span>
                    <h3 className="mt-6 text-lg font-semibold">{title}</h3>
                    <p className="text-muted-foreground mx-auto mt-2 max-w-xs text-sm leading-relaxed">{text}</p>
                  </div>
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        {/* ---------------------------------------------------------------- use cases */}
        <section id="use-cases" className="mx-auto grid max-w-6xl scroll-mt-24 items-center gap-14 px-6 py-28 lg:grid-cols-2">
          <Reveal>
            <div className="relative">
              <div className="relative aspect-[4/3] overflow-hidden rounded-[2rem] border shadow-xl">
                <Image src="/photos/reading.webp" alt="A person reading a printed report at a table" fill sizes="(min-width: 1024px) 560px, 100vw" className="object-cover" />
              </div>
              <div className="bg-background/90 absolute -right-4 -bottom-6 hidden rounded-2xl border p-4 shadow-xl backdrop-blur sm:block">
                <p className="text-muted-foreground text-xs">Answer sources</p>
                <div className="mt-2 flex gap-2">
                  {["p. 4", "p. 12", "p. 31"].map((p) => (
                    <span key={p} className="bg-primary/10 text-primary rounded-md px-2 py-1 text-xs font-medium">
                      {p}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </Reveal>
          <div>
            <Reveal>
              <p className="text-primary text-sm font-semibold tracking-wide uppercase">Use cases</p>
              <h2 className="mt-3 text-3xl font-semibold tracking-tight text-balance sm:text-[2.6rem] sm:leading-[1.15]">
                For anyone who reads to decide
              </h2>
            </Reveal>
            <div className="mt-10 grid gap-4">
              {USE_CASES.map(({ icon: Icon, title, text }, i) => (
                <Reveal key={title} delay={i * 100}>
                  <div className="hover:bg-muted/50 flex gap-4 rounded-2xl border p-5 transition-colors">
                    <span className="brand-gradient grid size-11 shrink-0 place-items-center rounded-xl text-white">
                      <Icon className="size-5" aria-hidden />
                    </span>
                    <div>
                      <h3 className="font-semibold">{title}</h3>
                      <p className="text-muted-foreground mt-1 text-sm leading-relaxed">{text}</p>
                    </div>
                  </div>
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        {/* ---------------------------------------------------------------- privacy */}
        <section className="mx-auto max-w-6xl px-6 pb-28">
          <Reveal>
            <div className="bg-card grid gap-10 rounded-[2rem] border p-8 md:grid-cols-[1fr_1.4fr] md:p-12">
              <div>
                <span className="brand-gradient grid size-12 place-items-center rounded-2xl text-white">
                  <Lock className="size-5" aria-hidden />
                </span>
                <h2 className="mt-6 text-2xl font-semibold tracking-tight sm:text-3xl">Your knowledge stays yours</h2>
                <p className="text-muted-foreground mt-3">Security and privacy are built in, not added on.</p>
              </div>
              <ul className="grid gap-x-8 gap-y-6 sm:grid-cols-2">
                {[
                  ["Private workspaces", "Only members you invite can see a workspace's sources and answers."],
                  ["Roles on every request", "Owners, admins, editors and viewers, checked by the server every time."],
                  ["Documents stay data", "Instructions hidden inside documents are ignored when answering."],
                  ["Secure sign-in", "Verified emails, short-lived tokens and password reset by email."],
                ].map(([title, text]) => (
                  <li key={title} className="flex gap-3">
                    <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-500" aria-hidden />
                    <span>
                      <span className="block font-medium">{title}</span>
                      <span className="text-muted-foreground block text-sm leading-relaxed">{text}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </Reveal>
        </section>

        {/* ---------------------------------------------------------------- FAQ */}
        <section id="faq" className="mx-auto max-w-3xl scroll-mt-24 px-6 pb-28">
          <SectionHeading eyebrow="FAQ" title="Questions, answered" />
          <div className="mt-12 grid gap-3">
            {FAQ.map(({ q, a }, i) => (
              <Reveal key={q} delay={i * 60}>
                <details className="group bg-card open:shadow-sm rounded-2xl border px-6 py-5 transition-shadow [&_summary::-webkit-details-marker]:hidden">
                  <summary className="flex cursor-pointer items-center justify-between gap-4 font-medium">
                    {q}
                    <span className="bg-muted grid size-7 shrink-0 place-items-center rounded-full text-lg leading-none transition-transform duration-300 group-open:rotate-45" aria-hidden>
                      +
                    </span>
                  </summary>
                  <p className="text-muted-foreground mt-3 text-sm leading-relaxed">{a}</p>
                </details>
              </Reveal>
            ))}
          </div>
        </section>

        {/* ---------------------------------------------------------------- call to action */}
        <section className="px-4 pb-24 sm:px-6">
          <Reveal>
            <div className="relative mx-auto max-w-6xl overflow-hidden rounded-[2rem]">
              <Image src="/photos/laptop.webp" alt="" fill sizes="100vw" className="object-cover" />
              <div className="absolute inset-0 bg-gradient-to-r from-zinc-950/95 via-zinc-950/85 to-violet-950/70" aria-hidden />
              <div className="relative px-8 py-20 text-center text-white md:px-16">
                <LogoMark className="mx-auto size-12" />
                <h2 className="mx-auto mt-6 max-w-2xl text-3xl font-semibold tracking-tight text-balance sm:text-5xl">
                  Stop searching. Start knowing where it says so.
                </h2>
                <p className="mx-auto mt-5 max-w-lg text-lg text-white/70">
                  Create a workspace, add your first source and ask a question in under a minute.
                </p>
                <Button asChild size="lg" className="mt-9 h-12 rounded-full bg-white px-8 text-base text-zinc-950 hover:bg-zinc-200">
                  <Link href="/sign-up">
                    Start for free <ArrowRight className="size-4" aria-hidden />
                  </Link>
                </Button>
              </div>
            </div>
          </Reveal>
        </section>
      </main>

      <footer className="border-t">
        <div className="mx-auto grid max-w-6xl gap-8 px-6 py-12 sm:grid-cols-[1.5fr_1fr_1fr]">
          <div>
            <Logo />
            <p className="text-muted-foreground mt-3 max-w-xs text-sm">
              Answers from your own sources, with a citation for every claim.
            </p>
          </div>
          <nav aria-label="Product" className="grid content-start gap-2 text-sm">
            <span className="font-medium">Product</span>
            <a href="#features" className="text-muted-foreground hover:text-foreground">Features</a>
            <a href="#how-it-works" className="text-muted-foreground hover:text-foreground">How it works</a>
            <a href="#use-cases" className="text-muted-foreground hover:text-foreground">Use cases</a>
          </nav>
          <nav aria-label="Account" className="grid content-start gap-2 text-sm">
            <span className="font-medium">Account</span>
            <Link href="/sign-up" className="text-muted-foreground hover:text-foreground">Create account</Link>
            <Link href="/sign-in" className="text-muted-foreground hover:text-foreground">Sign in</Link>
            <Link href="/forgot-password" className="text-muted-foreground hover:text-foreground">Forgot password</Link>
          </nav>
        </div>
        <div className="text-muted-foreground mx-auto max-w-6xl border-t px-6 py-6 text-xs">
          © {new Date().getFullYear()} Elucen. Photos from Unsplash.
        </div>
      </footer>
    </div>
  );
}
