"use client";

import { useEffect, useState } from "react";

import { pageAssetUrl } from "@/hooks/use-pages";
import { COVER_GRADIENTS } from "@/lib/cover-gradients";
import { cn } from "@/lib/utils";

export { COVER_GRADIENTS };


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
