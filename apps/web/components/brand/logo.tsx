import { Sparkles } from "lucide-react";
import Link from "next/link";

import { cn } from "@/lib/utils";

/** The Elucen mark: a gradient tile with a sparkle, plus the wordmark. */
export function Logo({ href = "/", className, showWordmark = true }: { href?: string; className?: string; showWordmark?: boolean }) {
  return (
    <Link href={href} className={cn("group inline-flex items-center gap-2 font-semibold tracking-tight", className)} aria-label="Elucen home">
      <span className="brand-gradient grid size-8 place-items-center rounded-lg text-white shadow-sm ring-1 ring-black/5 transition-transform group-hover:scale-105">
        <Sparkles className="size-4" aria-hidden />
      </span>
      {showWordmark && <span className="text-lg">Elucen</span>}
    </Link>
  );
}
