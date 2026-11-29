"use client";

import { Highlight, HighlightItem } from "@animate-ui/react/primitives/effects/highlight";
import { FileText, Quote, ShieldCheck, Users } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useState, type ReactNode } from "react";

import { LogoMark } from "@/components/brand/logo";
import { cn } from "@/lib/utils";

const ADVANCE_MS = 7000;

function CitationVisual() {
  return (
    <div className="bg-background w-full max-w-md rounded-xl border shadow-xl shadow-black/5">
      <div className="flex items-center justify-between border-b px-5 py-3 text-sm">
        <span className="flex items-center gap-2 font-medium">
          <FileText className="size-4 text-red-500" aria-hidden /> Market report 2026
        </span>
        <span className="text-muted-foreground tabular-nums">p. 14</span>
      </div>
      <div className="space-y-3 p-6 text-sm leading-7">
        <p className="font-semibold">3.2 Growth by segment</p>
        <p className="text-muted-foreground">
          Enterprise accounts remained the largest segment by revenue.{" "}
          <mark className="text-foreground rounded bg-amber-200/80 px-1 py-0.5 dark:bg-amber-400/25">
            Mid-sized teams grew fastest, up 38% year over year.
          </mark>{" "}
          Most new seats came from operations and support.
        </p>
      </div>
    </div>
  );
}

function NoGuessVisual() {
  return (
    <div className="w-full max-w-md space-y-4">
      <div className="ml-auto w-fit rounded-2xl rounded-br-md bg-zinc-900 px-4 py-2.5 text-sm text-white dark:bg-zinc-100 dark:text-zinc-900">
        What did we charge for the Pro plan in 2024?
      </div>
      <div className="flex gap-3">
        <LogoMark className="size-7" />
        <div className="bg-background rounded-2xl rounded-tl-md border px-4 py-3 text-sm leading-relaxed shadow-xl shadow-black/5">
          I couldn&apos;t find this in your sources. They cover pricing from 2025 onwards. Adding the 2024 price list would
          let me answer.
        </div>
      </div>
    </div>
  );
}

function TeamVisual() {
  const people = [
    ["Priya Shah", "Owner", "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200"],
    ["Daniel Okafor", "Admin", "bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200"],
    ["Mei Tanaka", "Editor", "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200"],
    ["Sam Rivera", "Viewer", "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"],
  ];
  return (
    <div className="bg-background w-full max-w-md rounded-xl border shadow-xl shadow-black/5">
      <div className="flex items-center justify-between border-b px-5 py-3 text-sm">
        <span className="font-medium">Members</span>
        <span className="text-muted-foreground">4 people</span>
      </div>
      <ul className="divide-y">
        {people.map(([name, role, tone]) => (
          <li key={name} className="flex items-center gap-3 px-5 py-3 text-sm">
            <span className="bg-muted grid size-8 place-items-center rounded-full text-xs font-semibold">
              {name!.split(" ").map((w) => w[0]).join("")}
            </span>
            {name}
            <span className={cn("ml-auto rounded-md px-2 py-0.5 text-xs font-medium", tone)}>{role}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const TABS: { icon: typeof Quote; title: string; text: string; visual: ReactNode }[] = [
  {
    icon: Quote,
    title: "The exact sentence",
    text: "Citations open the original at the right page with the supporting sentence highlighted, or a video at the right moment.",
    visual: <CitationVisual />,
  },
  {
    icon: ShieldCheck,
    title: "No guessing",
    text: "Elucen answers only from your sources. When they don't cover a question, it says so and suggests what to add.",
    visual: <NoGuessVisual />,
  },
  {
    icon: Users,
    title: "Private, shared workspaces",
    text: "Invite your team with roles. Only members see a workspace, and access is checked on every request.",
    visual: <TeamVisual />,
  },
];

/** Notion-style showcase: pick a feature on the left (or let it advance), see it on the right. */
export function FeatureTabs() {
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const reduce = useReducedMotion();

  useEffect(() => {
    if (paused || reduce) return;
    const timer = setTimeout(() => setActive((i) => (i + 1) % TABS.length), ADVANCE_MS);
    return () => clearTimeout(timer);
  }, [active, paused, reduce]);

  return (
    <div className="grid items-stretch gap-8 lg:grid-cols-[0.9fr_1.1fr]" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
      {/* Animate UI Highlight: the grey background glides to the active feature. */}
      <Highlight
        mode="parent"
        controlledItems
        value={String(active)}
        hover={false}
        click={false}
        className="bg-muted/70 rounded-xl"
        containerClassName="grid content-center gap-2"
        transition={{ type: "spring", stiffness: 260, damping: 30 }}
      >
        <div className="contents" role="tablist" aria-label="Features">
        {TABS.map(({ icon: Icon, title, text }, i) => {
          const selected = i === active;
          return (
            <HighlightItem key={title} value={String(i)} asChild>
            <button
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls="feature-panel"
              onClick={() => setActive(i)}
              className="group relative overflow-hidden rounded-xl p-5 text-left"
            >
              <span className="flex items-center gap-2.5 font-semibold">
                <Icon className={cn("size-4", selected ? "text-foreground" : "text-muted-foreground")} aria-hidden />
                <span className={selected ? "" : "text-muted-foreground group-hover:text-foreground"}>{title}</span>
              </span>
              <span
                className={cn(
                  "text-muted-foreground grid text-[15px] leading-relaxed transition-all duration-300",
                  selected ? "mt-2 grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
                )}
              >
                <span className="overflow-hidden">{text}</span>
              </span>
              {selected && !reduce && (
                <motion.span
                  key={`${active}-${paused}`}
                  className="bg-foreground/70 absolute bottom-0 left-0 h-0.5"
                  initial={{ width: "0%" }}
                  animate={{ width: paused ? undefined : "100%" }}
                  transition={{ duration: ADVANCE_MS / 1000, ease: "linear" }}
                  aria-hidden
                />
              )}
            </button>
            </HighlightItem>
          );
        })}
        </div>
      </Highlight>

      <div
        id="feature-panel"
        role="tabpanel"
        className="relative grid min-h-[22rem] place-items-center overflow-hidden rounded-2xl border bg-[#f7f6f3] p-8 sm:p-12 dark:bg-zinc-900/60"
      >
        <AnimatePresence mode="wait">
          <motion.div
            key={active}
            className="flex w-full justify-center"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.3, ease: "easeOut" }}
          >
            {TABS[active]!.visual}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}
