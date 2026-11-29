"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

/**
 * A thin bar at the top of the window that starts the moment an internal link is clicked
 * and finishes when the new page renders, so navigation always feels immediate.
 */
export function RouteProgress() {
  const pathname = usePathname();
  const search = useSearchParams();
  const [progress, setProgress] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  // Start on click of a same-origin link that goes to a different page.
  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a");
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin) return;
      if (url.pathname === location.pathname && url.search === location.search) return;
      setProgress(8);
      if (timer.current) clearInterval(timer.current);
      // Ease toward 90% while waiting; the real finish comes from the route change.
      timer.current = setInterval(() => setProgress((p) => (p === null ? p : p + (90 - p) * 0.12)), 120);
    }
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  // Finish when the route actually changes.
  useEffect(() => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    setProgress((p) => (p === null ? null : 100));
    const t = setTimeout(() => setProgress(null), 260);
    return () => clearTimeout(t);
  }, [pathname, search]);

  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-[100] h-0.5" aria-hidden>
      <div
        className="bg-foreground h-full origin-left transition-[transform,opacity] duration-200 ease-out"
        style={{
          transform: `scaleX(${(progress ?? 0) / 100})`,
          opacity: progress === null || progress === 100 ? 0 : 1,
          transitionDuration: progress === 100 ? "260ms" : undefined,
        }}
      />
    </div>
  );
}
