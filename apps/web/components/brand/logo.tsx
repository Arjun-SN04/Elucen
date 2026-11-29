import Link from "next/link";

import { cn } from "@/lib/utils";

/**
 * The Elucen mark: a page with three lines of text, the middle one ending in a citation dot.
 * Ink tile in light mode, inverted in dark mode.
 */
export function LogoMark({ className, title }: { className?: string; title?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      className={cn("size-8 shrink-0", className)}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
    >
      {title && <title>{title}</title>}
      <rect x="1" y="1" width="30" height="30" rx="7.5" className="fill-zinc-900 dark:fill-zinc-50" />
      <g className="fill-white dark:fill-zinc-900">
        <rect x="8" y="9" width="16" height="2.6" rx="1.3" />
        <rect x="8" y="14.7" width="10.5" height="2.6" rx="1.3" />
        <rect x="8" y="20.4" width="13" height="2.6" rx="1.3" />
      </g>
      <circle cx="22.6" cy="16" r="2.3" fill="#F59E0B" />
    </svg>
  );
}

export function Logo({ href = "/", className, showWordmark = true }: { href?: string; className?: string; showWordmark?: boolean }) {
  return (
    <Link href={href} className={cn("inline-flex items-center gap-2.5 font-semibold tracking-tight", className)} aria-label="Elucen home">
      <LogoMark />
      {showWordmark && <span className="text-[1.1rem]">Elucen</span>}
    </Link>
  );
}
