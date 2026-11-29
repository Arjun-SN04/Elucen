"use client";

import { ShimmeringText } from "@animate-ui/react/primitives/texts/shimmering";
import { ArrowUp, FileText, Globe, Hash, Home, Library, MessageSquare, PlayCircle } from "lucide-react";
import { AnimatePresence, motion, useInView, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";

import { LogoMark } from "@/components/brand/logo";
import { PhotoBackdrop } from "@/components/landing/photo-backdrop";

const QUESTION = "Which customer segment grew fastest last year?";
const ANSWER =
  "Mid-sized teams grew fastest, up 38% year over year, driven mostly by adoption in operations and support roles.";

// The demo loop, in milliseconds from the start.
const TIMING = { typeStart: 600, typeEach: 38, search: 900, answerEach: 55, hold: 4200 };

type Phase = "typing" | "sent" | "searching" | "answering" | "cited";

function usePlayback(active: boolean, reduce: boolean) {
  const [phase, setPhase] = useState<Phase>(reduce ? "cited" : "typing");
  const [typed, setTyped] = useState(reduce ? QUESTION.length : 0);
  const [words, setWords] = useState(reduce ? ANSWER.split(" ").length : 0);
  const [cycle, setCycle] = useState(0);

  useEffect(() => {
    if (reduce || !active) return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const at = (ms: number, fn: () => void) => timers.push(setTimeout(fn, ms));
    setPhase("typing");
    setTyped(0);
    setWords(0);
    let t = TIMING.typeStart;
    for (let i = 1; i <= QUESTION.length; i++) at((t += TIMING.typeEach), () => setTyped(i));
    at((t += 350), () => setPhase("sent"));
    at((t += 450), () => setPhase("searching"));
    t += TIMING.search;
    at(t, () => setPhase("answering"));
    const total = ANSWER.split(" ").length;
    for (let i = 1; i <= total; i++) at((t += TIMING.answerEach), () => setWords(i));
    at((t += 400), () => setPhase("cited"));
    at((t += TIMING.hold), () => setCycle((c) => c + 1));
    return () => timers.forEach(clearTimeout);
  }, [active, reduce, cycle]);

  return { phase, typed, words };
}

const SIDEBAR_SOURCES = [
  { icon: FileText, label: "Market report 2026.pdf" },
  { icon: FileText, label: "Customer interviews.docx" },
  { icon: Globe, label: "Competitor pricing" },
  { icon: PlayCircle, label: "Launch keynote" },
  { icon: Hash, label: "Team notes.md" },
];

/** The hero: a calm app window that plays a short "ask, answer, cite" demo on a loop. */
export function HeroDemo() {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { margin: "-15% 0px" });
  const reduce = useReducedMotion() ?? false;
  const { phase, typed, words } = usePlayback(inView, reduce);
  const sent = phase !== "typing";
  const cited = phase === "cited";
  const answer = ANSWER.split(" ").slice(0, words).join(" ");

  return (
    <div ref={ref} className="relative overflow-hidden rounded-[1.75rem] px-3 pt-10 pb-3 sm:px-14 sm:pt-20 sm:pb-14">
      <PhotoBackdrop src="/photos/clouds.webp" priority position="center 60%" />
      <div className="bg-background relative overflow-hidden rounded-xl border shadow-[0_30px_80px_-30px_rgba(0,0,0,0.45)]" aria-hidden>
        <div className="flex h-9 items-center gap-1.5 border-b px-3.5">
          <span className="size-2.5 rounded-full bg-zinc-300 dark:bg-zinc-700" />
          <span className="size-2.5 rounded-full bg-zinc-300 dark:bg-zinc-700" />
          <span className="size-2.5 rounded-full bg-zinc-300 dark:bg-zinc-700" />
        </div>
        <div className="grid h-[24rem] grid-cols-1 text-left text-[12.5px] sm:grid-cols-[12rem_1fr] md:h-[27rem] lg:grid-cols-[12.5rem_1fr_1fr]">
          {/* Sidebar */}
          <div className="hidden flex-col gap-0.5 border-r p-3 sm:flex">
            <div className="mb-3 flex items-center gap-2 px-1.5 pt-0.5">
              <LogoMark className="size-5" />
              <span className="truncate font-semibold">Product Research</span>
            </div>
            {[
              { icon: Home, label: "Home" },
              { icon: MessageSquare, label: "Chat", active: true },
              { icon: Library, label: "Sources" },
            ].map(({ icon: Icon, label, active }) => (
              <span key={label} className={`flex items-center gap-2 rounded-md px-2 py-1.5 ${active ? "bg-muted font-medium" : "text-muted-foreground"}`}>
                <Icon className="size-3.5" strokeWidth={1.75} /> {label}
              </span>
            ))}
            <span className="text-muted-foreground mt-4 px-2 text-[10px] font-medium tracking-wider uppercase">Sources</span>
            {SIDEBAR_SOURCES.map(({ icon: Icon, label }) => (
              <span key={label} className="text-muted-foreground flex items-center gap-2 rounded-md px-2 py-1">
                <Icon className="size-3.5 shrink-0" strokeWidth={1.75} /> <span className="truncate">{label}</span>
              </span>
            ))}
          </div>

          {/* Chat */}
          <div className="flex min-w-0 flex-col p-5">
            <div className="min-h-9">
              <AnimatePresence>
                {sent && (
                  <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    className="bg-foreground text-background ml-auto w-fit max-w-[90%] rounded-2xl rounded-br-md px-3.5 py-2"
                  >
                    {QUESTION}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
            <div className="mt-4 min-h-28">
              {(phase === "searching" || phase === "answering" || cited) && (
                <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex gap-2.5">
                  <LogoMark className="size-6" />
                  <div className="min-w-0 leading-relaxed">
                    {phase === "searching" ? (
                      <ShimmeringText text="Searching your sources…" className="text-[12.5px]" duration={1.2} />
                    ) : (
                      <p>
                        {answer}
                        {cited && (
                          <>
                            <Cite n={1} />
                            <Cite n={2} />
                          </>
                        )}
                      </p>
                    )}
                    <AnimatePresence>
                      {cited && (
                        <motion.div
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0 }}
                          transition={{ duration: 0.35 }}
                          className="mt-3 flex flex-wrap gap-1.5"
                        >
                          <Chip n={1} label="Market report 2026" where="p. 14" />
                          <Chip n={2} label="Customer interviews" where="Findings" />
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </motion.div>
              )}
            </div>
            {/* Composer */}
            <div className="mt-auto flex items-center gap-2 rounded-xl border px-3 py-2.5">
              <span className={`min-w-0 flex-1 truncate ${phase === "typing" && typed > 0 ? "" : "text-muted-foreground"}`}>
                {phase === "typing" && typed > 0 ? (
                  <>
                    {QUESTION.slice(0, typed)}
                    <span className="bg-foreground ml-px inline-block h-3.5 w-px animate-pulse align-middle" />
                  </>
                ) : (
                  "Ask a question about your sources…"
                )}
              </span>
              <span className="bg-foreground text-background grid size-6 place-items-center rounded-full">
                <ArrowUp className="size-3.5" />
              </span>
            </div>
          </div>

          {/* Source viewer */}
          <div className="hidden min-w-0 flex-col border-l lg:flex">
            <div className="flex items-center justify-between border-b px-4 py-2.5">
              <span className="flex items-center gap-2 font-medium">
                <FileText className="text-muted-foreground size-3.5" strokeWidth={1.75} /> Market report 2026
              </span>
              <span className="text-muted-foreground tabular-nums">p. 14</span>
            </div>
            <div className="bg-muted/30 flex-1 p-4">
              <div className="bg-background h-full rounded-md border p-5 text-[11px] leading-[1.75] shadow-sm">
                <p className="mb-2 text-[13px] font-semibold">3.2 Growth by segment</p>
                <p className="text-muted-foreground">
                  Enterprise accounts remained the largest segment by revenue, while small teams were broadly flat.{" "}
                  {/* A highlighter sweep that also works when the sentence wraps across lines. */}
                  <span
                    className={`rounded-sm bg-gradient-to-r from-amber-200/90 to-amber-200/90 bg-no-repeat [box-decoration-break:clone] transition-[background-size,color] duration-700 ease-out dark:from-amber-400/30 dark:to-amber-400/30 ${cited ? "text-foreground bg-[length:100%_100%]" : "bg-[length:0%_100%]"}`}
                  >
                    Mid-sized teams grew fastest, increasing 38% year over year.
                  </span>{" "}
                  Most new seats came from operations and support.
                </p>
                <div className="mt-4 grid gap-1.5">
                  {[92, 78, 86, 60].map((w) => (
                    <div key={w} className="bg-muted h-1.5 rounded-full" style={{ width: `${w}%` }} />
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Cite({ n }: { n: number }) {
  return (
    <motion.span
      initial={{ scale: 0 }}
      animate={{ scale: 1 }}
      className="bg-foreground text-background mx-0.5 inline-grid size-[15px] translate-y-[-1px] place-items-center rounded-full align-middle text-[9px] font-semibold"
    >
      {n}
    </motion.span>
  );
}

function Chip({ n, label, where }: { n: number; label: string; where: string }) {
  return (
    <span className="bg-background inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px]">
      <span className="font-semibold">{n}</span>
      <FileText className="text-muted-foreground size-3" strokeWidth={1.75} />
      {label}
      <span className="text-muted-foreground">{where}</span>
    </span>
  );
}
