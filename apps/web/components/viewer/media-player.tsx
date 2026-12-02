"use client";

import { useEffect, useRef } from "react";

/** An uploaded recording, started at the cited moment (re-seeks when a new citation opens). */
export function MediaPlayer({ url, kind, startMs, nonce }: { url: string; kind: "audio" | "video"; startMs: number; nonce: number }) {
  const ref = useRef<HTMLMediaElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const seek = () => {
      el.currentTime = startMs / 1000;
    };
    if (el.readyState >= 1) seek();
    else el.addEventListener("loadedmetadata", seek, { once: true });
    return () => el.removeEventListener("loadedmetadata", seek);
  }, [startMs, nonce, url]);
  return (
    <div className="border-b bg-black/90 p-3">
      {kind === "video" ? (
        <video ref={(el) => void (ref.current = el)} src={url} controls className="mx-auto max-h-80 w-full rounded" />
      ) : (
        <audio ref={(el) => void (ref.current = el)} src={url} controls className="w-full" />
      )}
    </div>
  );
}
