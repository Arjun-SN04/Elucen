"use client";

import { useEffect, useState } from "react";

import { pageAssetUrl } from "@/hooks/use-pages";
import { cn } from "@/lib/utils";

export const COVER_GRADIENTS: Record<string, string> = {
  dawn: "linear-gradient(120deg, #fde68a 0%, #fca5a5 50%, #c4b5fd 100%)",
  sea: "linear-gradient(120deg, #a5f3fc 0%, #93c5fd 50%, #c7d2fe 100%)",
  forest: "linear-gradient(120deg, #bbf7d0 0%, #6ee7b7 50%, #5eead4 100%)",
  dusk: "linear-gradient(120deg, #312e81 0%, #6d28d9 50%, #db2777 100%)",
  sand: "linear-gradient(120deg, #fef3c7 0%, #fde68a 50%, #fed7aa 100%)",
  slate: "linear-gradient(120deg, #e2e8f0 0%, #cbd5e1 50%, #94a3b8 100%)",
  ink: "linear-gradient(120deg, #0f172a 0%, #1e293b 50%, #334155 100%)",
  rose: "linear-gradient(120deg, #ffe4e6 0%, #fbcfe8 50%, #f5d0fe 100%)",
};

/** A page's cover: a preset gradient ("gradient:dawn") or an uploaded image ("asset:<key>"). */
export function PageCover({ workspaceId, cover, className }: { workspaceId: string; cover: string; className?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const isAsset = cover.startsWith("asset:");
  useEffect(() => {
    if (!isAsset) return;
    let cancelled = false;
    void pageAssetUrl(workspaceId, cover.slice("asset:".length)).then((u) => !cancelled && setUrl(u));
    return () => {
      cancelled = true;
    };
  }, [cover, isAsset, workspaceId]);

  const background = isAsset
    ? url
      ? `center / cover no-repeat url("${url}")`
      : "var(--muted)"
    : (COVER_GRADIENTS[cover.slice("gradient:".length)] ?? COVER_GRADIENTS.slate);
  return <div className={cn("h-48 w-full md:h-56", className)} style={{ background }} aria-hidden />;
}
