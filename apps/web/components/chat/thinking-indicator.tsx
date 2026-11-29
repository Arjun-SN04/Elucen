"use client";

import { ShimmeringText } from "@animate-ui/react/primitives/texts/shimmering";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";

import { LogoMark } from "@/components/brand/logo";

/** The assistant avatar while it works: the logo inside a slowly turning amber ring. */
export function ThinkingAvatar() {
  const reduce = useReducedMotion();
  return (
    <span className="relative mt-0.5 grid size-7 shrink-0 place-items-center" aria-hidden>
      <motion.span
        className="absolute -inset-[3px] rounded-[11px]"
        style={{
          background: "conic-gradient(from 0deg, transparent 0deg, rgb(245 158 11 / 0.9) 90deg, transparent 180deg)",
          mask: "linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0)",
          WebkitMask: "linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)",
          WebkitMaskComposite: "xor",
          padding: 1.5,
        }}
        animate={reduce ? undefined : { rotate: 360 }}
        transition={{ duration: 1.6, ease: "linear", repeat: Infinity }}
      />
      <LogoMark className="size-7" />
    </span>
  );
}

function Dots() {
  const reduce = useReducedMotion();
  return (
    <span className="flex items-center gap-1" aria-hidden>
      {[0, 1, 2].map((i) => (
        <motion.span
          key={i}
          className="bg-muted-foreground/70 size-1.5 rounded-full"
          animate={reduce ? { opacity: [0.4, 1, 0.4] } : { y: [0, -4, 0], opacity: [0.4, 1, 0.4] }}
          transition={{ duration: 0.9, repeat: Infinity, delay: i * 0.15, ease: "easeInOut" }}
        />
      ))}
    </span>
  );
}

/** Bouncing dots, the current step as shimmering text, and faint lines where the answer will go. */
export function ThinkingIndicator({ status }: { status: string }) {
  return (
    <div className="grid gap-3 pt-1" role="status" aria-live="polite" aria-label={status}>
      <div className="flex items-center gap-2.5 text-sm">
        <Dots />
        <AnimatePresence mode="wait" initial={false}>
          <motion.span
            key={status}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.25 }}
          >
            <ShimmeringText text={status} duration={1.4} />
          </motion.span>
        </AnimatePresence>
      </div>
      <div className="grid gap-2" aria-hidden>
        {[92, 76, 54].map((w, i) => (
          <motion.span
            key={w}
            className="bg-muted h-2.5 rounded-full"
            style={{ width: `${w}%` }}
            animate={{ opacity: [0.35, 0.7, 0.35] }}
            transition={{ duration: 1.6, repeat: Infinity, delay: i * 0.2, ease: "easeInOut" }}
          />
        ))}
      </div>
    </div>
  );
}
