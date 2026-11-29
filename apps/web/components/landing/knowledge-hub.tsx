"use client";

import { Check, FileText, Globe, Hash, PlayCircle, type LucideIcon } from "lucide-react";
import { motion, useInView, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";

import { LogoMark } from "@/components/brand/logo";

const SOURCES: { icon: LucideIcon; name: string; meta: string }[] = [
  { icon: FileText, name: "Annual report 2026.pdf", meta: "148 pages" },
  { icon: FileText, name: "Team handbook.docx", meta: "36 pages" },
  { icon: Globe, name: "Help center", meta: "212 articles" },
  { icon: PlayCircle, name: "All-hands recording", meta: "54 min" },
  { icon: Hash, name: "Meeting notes", meta: "1,240 notes" },
];

const STEP_MS = 650;

/** A workspace's sources that index themselves, one after another, when scrolled into view. */
export function KnowledgeHub() {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, margin: "-20% 0px" });
  const reduce = useReducedMotion() ?? false;
  const [done, setDone] = useState(reduce ? SOURCES.length : 0);

  useEffect(() => {
    if (!inView || reduce) return;
    const timers = SOURCES.map((_, i) => setTimeout(() => setDone(i + 1), STEP_MS * (i + 1)));
    return () => timers.forEach(clearTimeout);
  }, [inView, reduce]);

  const passages = [612, 220, 891, 81, 212].slice(0, done).reduce((a, b) => a + b, 0);

  return (
    <div ref={ref} className="bg-background overflow-hidden rounded-2xl border shadow-[0_24px_60px_-28px_rgba(0,0,0,0.25)]">
      <div className="flex items-center gap-3 border-b px-6 py-4">
        <LogoMark className="size-7" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">Company knowledge</p>
          <p className="text-muted-foreground text-xs tabular-nums">
            {done}/{SOURCES.length} sources · {passages.toLocaleString()} passages indexed
          </p>
        </div>
      </div>
      <ul className="divide-y">
        {SOURCES.map(({ icon: Icon, name, meta }, i) => {
          const ready = i < done;
          const indexing = i === done && inView;
          return (
            <li key={name} className="relative flex items-center gap-3.5 px-6 py-3.5">
              <span className="bg-muted/60 grid size-8 shrink-0 place-items-center rounded-lg border">
                <Icon className="text-muted-foreground size-4" strokeWidth={1.75} aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{name}</span>
                <span className="text-muted-foreground block text-xs">{meta}</span>
              </span>
              <span className="text-muted-foreground flex w-20 items-center justify-end gap-1.5 text-xs">
                {ready ? (
                  <motion.span initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} className="text-foreground flex items-center gap-1">
                    <Check className="size-3.5" aria-hidden /> Ready
                  </motion.span>
                ) : indexing ? (
                  "Indexing…"
                ) : (
                  "Queued"
                )}
              </span>
              {indexing && (
                <motion.span
                  className="bg-foreground/80 absolute bottom-0 left-0 h-px"
                  initial={{ width: "0%" }}
                  animate={{ width: "100%" }}
                  transition={{ duration: STEP_MS / 1000, ease: "linear" }}
                  aria-hidden
                />
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
