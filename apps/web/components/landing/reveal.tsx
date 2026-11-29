"use client";

import { Slide } from "@animate-ui/react/primitives/effects/slide";
import type { ReactNode } from "react";

/** Slides content up into place the first time it scrolls into view (Animate UI). */
export function Reveal({ children, delay = 0, className }: { children: ReactNode; delay?: number; className?: string }) {
  return (
    <Slide direction="up" offset={24} delay={delay} inView inViewOnce inViewMargin="-80px" className={className}>
      {children}
    </Slide>
  );
}
