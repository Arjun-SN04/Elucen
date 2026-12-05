"use client";

import { ArrowLeft, AudioLines, Loader2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { RunStatusBadge } from "@/components/research/run-status";
import { Skeleton } from "@/components/ui/skeleton";
import { NotFoundState } from "@/components/layout/full-page-state";
import { useCurrentWorkspace } from "@/components/workspace/workspace-context";
import { useAudioOverview, type ScriptLine } from "@/hooks/use-studio";
import { cn } from "@/lib/utils";

const SPEEDS = [1, 1.25, 1.5, 2];
const HOSTS = { A: "Host A", B: "Host B" } as const;

const PROGRESS: Record<string, string> = {
  queued: "Waiting to start…",
  scripting: "Writing the conversation from your sources…",
  speaking: "Recording both voices and putting the episode together…",
};

/** The line playing at `ms`: the last one that has started (pauses keep the previous line lit). */
export function activeLine(script: ScriptLine[], ms: number): number {
  let current = -1;
  for (let i = 0; i < script.length; i++) {
    const start = script[i]!.start_ms;
    if (start == null || start > ms) break;
    current = i;
  }
  return current;
}

function clock(ms: number): string {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** An audio overview: the player and its transcript, highlighted and scrolled in time with the audio. */
export function AudioView({ overviewId }: { overviewId: string }) {
  const workspace = useCurrentWorkspace();
  const query = useAudioOverview(workspace.id, overviewId);
  const audio = useRef<HTMLAudioElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const [ms, setMs] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [follow, setFollow] = useState(true);

  const data = query.data;
  const script = data?.script ?? [];
  const current = activeLine(script, ms);

  useEffect(() => {
    if (!follow || current < 0 || !list.current) return;
    const el = list.current.querySelector<HTMLElement>(`[data-line="${current}"]`);
    el?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [current, follow]);

  useEffect(() => {
    if (audio.current) audio.current.playbackRate = speed;
  }, [speed]);

  if (query.isPending) {
    return (
      <div className="mx-auto grid max-w-3xl gap-4 p-6 md:p-10">
        <Skeleton className="h-8 w-1/2" />
        <Skeleton className="h-14" />
        <Skeleton className="h-64" />
      </div>
    );
  }
  if (!data) return <NotFoundState title="Audio overview not found" href={`/w/${workspace.id}/studio`} back="Back to Studio" />;

  function seek(line: ScriptLine) {
    const el = audio.current;
    if (!el || line.start_ms == null) return;
    el.currentTime = line.start_ms / 1000;
    setMs(line.start_ms);
    setFollow(true);
    void el.play().catch(() => undefined);
  }

  return (
    <div className="mx-auto grid max-w-3xl gap-6 p-6 md:p-10">
      <Link href={`/w/${workspace.id}/studio`} className="text-muted-foreground hover:text-foreground flex w-fit items-center gap-1 text-sm">
        <ArrowLeft className="size-4" /> Studio
      </Link>
      <header className="flex items-start gap-3">
        <span className="bg-primary/10 text-primary grid size-10 shrink-0 place-items-center rounded-lg">
          <AudioLines className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold tracking-tight">{data.title || "Audio overview"}</h1>
          <p className="text-muted-foreground text-xs">
            {data.source_ids.length} source{data.source_ids.length === 1 ? "" : "s"}
            {data.focus && ` · focus: ${data.focus}`}
            {data.duration_ms ? ` · ${clock(data.duration_ms)}` : ""}
          </p>
        </div>
        {data.status !== "done" && <RunStatusBadge status={data.status} className="mt-1" />}
      </header>

      {data.status === "failed" && (
        <p className="border-destructive/30 bg-destructive/5 text-destructive rounded-lg border p-3 text-sm" role="alert" data-testid="studio-error">
          {data.error || "This audio overview couldn't be made."}
        </p>
      )}
      {PROGRESS[data.status] && (
        <div className="text-muted-foreground flex items-center gap-2 rounded-lg border border-dashed p-4 text-sm" aria-live="polite">
          <Loader2 className="text-primary size-4 animate-spin" /> {PROGRESS[data.status]}
        </div>
      )}

      {data.status === "done" && data.audio_url && (
        <div className="bg-card sticky top-2 z-10 grid gap-2 rounded-xl border p-3 shadow-sm">
          <audio
            ref={audio}
            src={data.audio_url}
            controls
            preload="metadata"
            className="w-full"
            aria-label="Audio overview"
            onTimeUpdate={(e) => setMs(e.currentTarget.currentTime * 1000)}
            onSeeked={(e) => setMs(e.currentTarget.currentTime * 1000)}
            onLoadedMetadata={(e) => (e.currentTarget.playbackRate = speed)}
          />
          <div className="flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-1" role="group" aria-label="Playback speed">
              {SPEEDS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSpeed(s)}
                  aria-pressed={speed === s}
                  className={cn(
                    "rounded-md px-2 py-0.5 tabular-nums",
                    speed === s ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted",
                  )}
                >
                  {s}×
                </button>
              ))}
            </div>
            {!follow && (
              <button type="button" onClick={() => setFollow(true)} className="text-primary hover:underline">
                Follow along
              </button>
            )}
          </div>
        </div>
      )}

      {script.length > 0 && (
        <section aria-label="Transcript">
          <ol ref={list} className="grid gap-1" onWheel={() => setFollow(false)} onTouchMove={() => setFollow(false)}>
            {script.map((line, i) => (
              <li key={i} data-line={i}>
                <button
                  type="button"
                  onClick={() => seek(line)}
                  disabled={line.start_ms == null || !data.audio_url}
                  aria-current={i === current ? "true" : undefined}
                  className={cn(
                    "grid w-full grid-cols-[4.5rem_minmax(0,1fr)] gap-3 rounded-lg px-3 py-2 text-left transition-colors disabled:cursor-default",
                    i === current ? "bg-primary/10" : "hover:bg-muted/60",
                  )}
                >
                  <span className="pt-0.5">
                    <span className={cn("block text-xs font-semibold", line.speaker === "A" ? "text-primary" : "text-violet-600 dark:text-violet-400")}>
                      {HOSTS[line.speaker]}
                    </span>
                    {line.start_ms != null && <span className="text-muted-foreground block text-[0.7rem] tabular-nums">{clock(line.start_ms)}</span>}
                  </span>
                  <span className={cn("text-sm leading-relaxed", i !== current && current >= 0 && "text-muted-foreground")}>{line.text}</span>
                </button>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}
