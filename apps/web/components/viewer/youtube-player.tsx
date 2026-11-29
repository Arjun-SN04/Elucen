"use client";

/**
 * A privacy-enhanced YouTube embed that starts at the cited moment. Changing `startMs` (or
 * `nonce`) reloads the player at the new time.
 */
export function YouTubePlayer({ videoId, startMs, nonce }: { videoId: string; startMs: number; nonce: number }) {
  const start = Math.max(0, Math.floor(startMs / 1000));
  const src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}?start=${start}&autoplay=1&rel=0`;
  return (
    <div className="aspect-video w-full shrink-0 bg-black">
      <iframe
        key={`${start}-${nonce}`}
        src={src}
        title="YouTube video player"
        className="size-full"
        allow="autoplay; encrypted-media; picture-in-picture"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
        data-testid="youtube-player"
        data-start={start}
      />
    </div>
  );
}
