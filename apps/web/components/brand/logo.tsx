import Link from "next/link";
import { useId } from "react";

import { cn } from "@/lib/utils";

/**
 * The Elucen mark: a page with three lines of text, the middle one highlighted and ending in a
 * citation dot. It stands for what Elucen does: find the passage and show where it came from.
 */
export function LogoMark({ className, title }: { className?: string; title?: string }) {
  const id = useId();
  return (
    <svg viewBox="0 0 32 32" className={cn("size-8 shrink-0", className)} role={title ? "img" : undefined} aria-hidden={title ? undefined : true}>
      {title && <title>{title}</title>}
      <defs>
        <linearGradient id={`${id}-bg`} x1="2" y1="2" x2="30" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#4F46E5" />
          <stop offset="0.55" stopColor="#7C3AED" />
          <stop offset="1" stopColor="#A855F7" />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="30" height="30" rx="8.5" fill={`url(#${id}-bg)`} />
      <rect x="1.5" y="1.5" width="29" height="29" rx="8" fill="none" stroke="white" strokeOpacity="0.18" />
      <rect x="8" y="9" width="16" height="2.6" rx="1.3" fill="white" fillOpacity="0.92" />
      <rect x="8" y="14.7" width="10.5" height="2.6" rx="1.3" fill="white" />
      <circle cx="22.6" cy="16" r="2.3" fill="#FDE68A" />
      <rect x="8" y="20.4" width="13" height="2.6" rx="1.3" fill="white" fillOpacity="0.92" />
    </svg>
  );
}

export function Logo({ href = "/", className, showWordmark = true }: { href?: string; className?: string; showWordmark?: boolean }) {
  return (
    <Link href={href} className={cn("group inline-flex items-center gap-2.5 font-semibold tracking-tight", className)} aria-label="Elucen home">
      <LogoMark className="transition-transform duration-300 group-hover:-rotate-6 group-hover:scale-105" />
      {showWordmark && <span className="text-[1.15rem]">Elucen</span>}
    </Link>
  );
}
