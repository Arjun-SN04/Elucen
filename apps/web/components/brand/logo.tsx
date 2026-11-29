import Link from "next/link";
import { useId } from "react";

import { cn } from "@/lib/utils";

/**
 * The Elucen mark: two interlocking aperture brackets framing a faceted amber prism core,
 * symbolizing illuminated, verifiable answers drawn directly from sources.
 */
export function LogoMark({ className, title }: { className?: string; title?: string }) {
  const id = useId();
  const bgId = `${id}-bg`;
  const rimId = `${id}-rim`;
  const glowId = `${id}-glow`;

  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      className={cn("size-8 shrink-0", className)}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
    >
      {title && <title>{title}</title>}
      <defs>
        <linearGradient id={bgId} x1="8" y1="4" x2="56" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#232329" />
          <stop offset="100%" stopColor="#09090B" />
        </linearGradient>
        <linearGradient id={rimId} x1="32" y1="2" x2="32" y2="62" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.24" />
          <stop offset="50%" stopColor="#FFFFFF" stopOpacity="0.08" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.04" />
        </linearGradient>
        <radialGradient id={glowId} cx="50%" cy="50%" r="44%">
          <stop offset="0%" stopColor="#F59E0B" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#F59E0B" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect x="2" y="2" width="60" height="60" rx="16" fill={`url(#${bgId})`} />
      <rect x="2" y="2" width="60" height="60" rx="16" fill={`url(#${glowId})`} />
      <rect x="2.75" y="2.75" width="58.5" height="58.5" rx="15.25" stroke={`url(#${rimId})`} strokeWidth="1.5" />
      <path
        d="M15 24.5C15 19.2533 19.2533 15 24.5 15H40.5L34 21.5H24.5C22.8431 21.5 21.5 22.8431 21.5 24.5V34L15 40.5V24.5Z"
        fill="#FFFFFF"
      />
      <path
        d="M49 39.5C49 44.7467 44.7467 49 39.5 49H23.5L30 42.5H39.5C41.1569 42.5 42.5 41.1569 42.5 39.5V30L49 23.5V39.5Z"
        fill="#C4C4CC"
      />
      <path d="M32 24L40 32H24L32 24Z" fill="#FCD34D" />
      <path d="M24 32H40L32 40L24 32Z" fill="#F59E0B" />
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
