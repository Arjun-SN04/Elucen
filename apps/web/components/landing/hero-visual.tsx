"use client";

import { CheckCircle2, FileText, Globe, Loader2 } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import Image from "next/image";
import { useEffect, useState } from "react";

import { LogoMark } from "@/components/brand/logo";

function Float({ children, delay = 0, className }: { children: React.ReactNode; delay?: number; className?: string }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 20, scale: 0.96 }}
      animate={reduce ? { opacity: 1, y: 0, scale: 1 } : { opacity: 1, y: [0, -8, 0], scale: 1 }}
      transition={
        reduce
          ? { duration: 0.4, delay }
          : {
              opacity: { duration: 0.6, delay },
              scale: { duration: 0.6, delay },
              y: { duration: 6, delay: delay + 0.6, repeat: Infinity, ease: "easeInOut" },
            }
      }
    >
      {children}
    </motion.div>
  );
}

/** Progress that fills up, pauses and starts over, like a source being processed. */
function useLoopingProgress() {
  const [value, setValue] = useState(18);
  useEffect(() => {
    const timer = setInterval(() => setValue((v) => (v >= 100 ? 12 : Math.min(100, v + 7))), 450);
    return () => clearInterval(timer);
  }, []);
  return value;
}

/** Hero photo with floating glass cards that show what Elucen does. */
export function HeroVisual() {
  const progress = useLoopingProgress();
  return (
    <div className="relative mx-auto w-full max-w-xl lg:max-w-none">
      <motion.div
        initial={{ opacity: 0, scale: 0.97 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
        className="relative aspect-[4/5] overflow-hidden rounded-[2rem] shadow-2xl shadow-violet-950/20 ring-1 ring-black/5 sm:aspect-[5/5] dark:ring-white/10"
      >
        <Image
          src="/photos/hero.webp"
          alt="A woman researching on a laptop at her desk"
          fill
          priority
          sizes="(min-width: 1024px) 560px, 90vw"
          className="object-cover object-[35%_center]"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/45 via-black/0 to-black/0" aria-hidden />
      </motion.div>

      {/* Answer with a citation */}
      <Float delay={0.5} className="absolute -bottom-6 left-3 w-[19rem] sm:-left-10 sm:w-[21rem]">
        <div className="bg-background/85 rounded-2xl border p-4 shadow-xl backdrop-blur-xl">
          <div className="flex items-center gap-2">
            <LogoMark className="size-6" />
            <span className="text-xs font-medium">Elucen</span>
            <span className="text-muted-foreground ml-auto text-[11px]">just now</span>
          </div>
          <p className="mt-3 text-[13px] leading-relaxed">
            Use a <span className="font-semibold">coarse grind</span> for a French press, so the grounds can steep for
            four minutes without over-extracting
            <span className="bg-primary text-primary-foreground ml-1 inline-grid size-4 place-items-center rounded-full align-middle text-[10px] font-semibold">
              1
            </span>
          </p>
          <div className="mt-3 inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px]">
            <FileText className="size-3 text-red-500" aria-hidden /> Coffee Brewing Guide
            <span className="text-muted-foreground">p. 2</span>
          </div>
        </div>
      </Float>

      {/* Source being processed */}
      <Float delay={0.8} className="absolute top-6 -right-2 w-56 sm:-right-8">
        <div className="bg-background/85 rounded-2xl border p-3.5 shadow-xl backdrop-blur-xl">
          <div className="flex items-center gap-2 text-xs font-medium">
            {progress >= 100 ? (
              <CheckCircle2 className="size-4 text-emerald-500" aria-hidden />
            ) : (
              <Loader2 className="text-primary size-4 animate-spin" aria-hidden />
            )}
            {progress >= 100 ? "Ready to ask" : "Reading sources"}
            <span className="text-muted-foreground ml-auto tabular-nums">{progress}%</span>
          </div>
          <div className="bg-muted mt-2.5 h-1.5 overflow-hidden rounded-full">
            <motion.div className="brand-gradient h-full rounded-full" animate={{ width: `${progress}%` }} transition={{ duration: 0.4 }} />
          </div>
          <div className="text-muted-foreground mt-2.5 grid gap-1.5 text-[11px]">
            <span className="flex items-center gap-1.5">
              <FileText className="size-3 text-red-500" aria-hidden /> Annual-report.pdf
            </span>
            <span className="flex items-center gap-1.5">
              <Globe className="size-3 text-emerald-500" aria-hidden /> Market overview (web page)
            </span>
          </div>
        </div>
      </Float>

      {/* Verified badge */}
      <Float delay={1.1} className="absolute top-1/2 -left-4 hidden sm:block">
        <div className="bg-background/85 flex items-center gap-2 rounded-full border py-1.5 pr-3.5 pl-1.5 text-xs font-medium shadow-lg backdrop-blur-xl">
          <span className="grid size-6 place-items-center rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="size-3.5" aria-hidden />
          </span>
          Every claim cited
        </div>
      </Float>
    </div>
  );
}
