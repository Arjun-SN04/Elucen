import Image from "next/image";

import { cn } from "@/lib/utils";

/**
 * A product screenshot in a browser-style frame. Shows the light or dark capture to match the
 * current theme.
 */
export function Screenshot({
  name,
  alt,
  priority,
  className,
}: {
  /** Base name in /public/landing: `${name}-light.webp` and `${name}-dark.webp`. */
  name: string;
  alt: string;
  priority?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("bg-background overflow-hidden rounded-xl border shadow-2xl shadow-black/10 dark:shadow-black/40", className)}>
      <div className="bg-muted/60 flex h-9 items-center gap-1.5 border-b px-4" aria-hidden>
        <span className="size-2.5 rounded-full bg-red-400/70" />
        <span className="size-2.5 rounded-full bg-amber-400/70" />
        <span className="size-2.5 rounded-full bg-emerald-400/70" />
      </div>
      <Image src={`/landing/${name}-light.webp`} alt={alt} width={1440} height={900} priority={priority} className="block w-full dark:hidden" sizes="(min-width: 1152px) 1152px, 100vw" />
      <Image src={`/landing/${name}-dark.webp`} alt={alt} width={1440} height={900} priority={priority} className="hidden w-full dark:block" sizes="(min-width: 1152px) 1152px, 100vw" />
    </div>
  );
}
