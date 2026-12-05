"use client";

import { AudioLines, GraduationCap, Layers, ListChecks, Loader2, MoreHorizontal, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { RunStatusBadge } from "@/components/research/run-status";
import { SourceIcon } from "@/components/sources/source-icon";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useCurrentWorkspace } from "@/components/workspace/workspace-context";
import { useReadySources } from "@/hooks/use-sources";
import {
  useAudioOverviews,
  useCreateAudio,
  useCreateStudySet,
  useDeleteAudio,
  useStudyActions,
  useStudySets,
  type AudioOverview,
  type StudySet,
} from "@/hooks/use-studio";
import { atLeast } from "@/lib/roles";
import { timeAgo } from "@/lib/time";
import { cn } from "@/lib/utils";

const MAX_SOURCES = 20;

function formatDuration(ms: number | null | undefined): string {
  if (!ms) return "";
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Make audio overviews, flashcards and quizzes from chosen sources, and open earlier ones. */
export function StudioHome() {
  const workspace = useCurrentWorkspace();
  const router = useRouter();
  const sources = useReadySources(workspace.id);
  const audios = useAudioOverviews(workspace.id);
  const sets = useStudySets(workspace.id);
  const createAudio = useCreateAudio(workspace.id);
  const createSet = useCreateStudySet(workspace.id);
  const canEdit = atLeast(workspace.role, "editor");
  const [selected, setSelected] = useState<string[]>([]);
  const [filter, setFilter] = useState("");
  const [focus, setFocus] = useState("");
  const [count, setCount] = useState(10);
  const [making, setMaking] = useState<"audio" | "flashcards" | "quiz" | null>(null);

  const all = sources.data ?? [];
  const visible = all.filter((s) => s.title.toLowerCase().includes(filter.trim().toLowerCase()));
  const busy = createAudio.isPending || createSet.isPending;
  const ready = selected.length > 0 && !busy;

  function toggle(id: string) {
    setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : cur.length >= MAX_SOURCES ? cur : [...cur, id]));
  }

  function make(kind: "audio" | "flashcards" | "quiz") {
    setMaking(kind);
    const onError = (e: Error) => toast.error(e.message);
    if (kind === "audio") {
      createAudio.mutate(
        { source_ids: selected, focus: focus.trim() },
        { onSuccess: (row) => router.push(`/w/${workspace.id}/studio/audio/${row.id}`), onError },
      );
    } else {
      createSet.mutate(
        { type: kind, source_ids: selected, focus: focus.trim(), count },
        { onSuccess: (row) => router.push(`/w/${workspace.id}/studio/sets/${row.id}`), onError },
      );
    }
  }

  return (
    <div className="mx-auto grid max-w-5xl gap-8 p-6 md:p-10">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
          <GraduationCap className="text-primary size-6" aria-hidden /> Studio
        </h1>
        <p className="text-muted-foreground mt-1 text-sm">
          Turn sources into a two-host audio overview, flashcards or a quiz. Every card and question links back to where it
          came from.
        </p>
      </div>

      {canEdit && (
        <section className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]" aria-label="Make something">
          <div className="bg-card grid content-start gap-3 rounded-xl border p-4 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-medium">1. Pick sources</h2>
              <span className="text-muted-foreground text-xs">
                {selected.length ? `${selected.length} selected` : `Up to ${MAX_SOURCES}`}
                {selected.length > 0 && (
                  <button type="button" className="text-primary ml-2 hover:underline" onClick={() => setSelected([])}>
                    Clear
                  </button>
                )}
              </span>
            </div>
            <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter sources" aria-label="Filter sources" className="h-8" />
            <ul className="grid max-h-72 gap-0.5 overflow-y-auto" aria-label="Sources">
              {sources.isPending ? (
                <Skeleton className="h-24" />
              ) : visible.length === 0 ? (
                <li className="text-muted-foreground p-4 text-center text-sm">
                  {all.length ? "No sources match." : "Add sources first: Studio works from processed sources."}
                </li>
              ) : (
                visible.map((s) => (
                  <li key={s.id}>
                    <label className="hover:bg-muted/60 flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-sm">
                      <Checkbox checked={selected.includes(s.id)} onCheckedChange={() => toggle(s.id)} aria-label={s.title} />
                      <SourceIcon type={s.type} />
                      <span className="min-w-0 flex-1 truncate">{s.title}</span>
                    </label>
                  </li>
                ))
              )}
            </ul>
          </div>

          <div className="bg-card grid content-start gap-3 rounded-xl border p-4 shadow-xs">
            <h2 className="text-sm font-medium">2. Make</h2>
            <Input
              value={focus}
              onChange={(e) => setFocus(e.target.value)}
              placeholder="Focus (optional), e.g. the methods"
              aria-label="Focus"
              maxLength={300}
              className="h-8"
            />
            <MakeButton
              icon={AudioLines}
              title="Audio overview"
              description="Two hosts talk it through, with a synced transcript."
              disabled={!ready}
              busy={busy && making === "audio"}
              onClick={() => make("audio")}
            />
            <MakeButton
              icon={Layers}
              title="Flashcards"
              description="Question on the front, answer on the back."
              disabled={!ready}
              busy={busy && making === "flashcards"}
              onClick={() => make("flashcards")}
            />
            <MakeButton
              icon={ListChecks}
              title="Quiz"
              description="Multiple choice, with explanations and a score."
              disabled={!ready}
              busy={busy && making === "quiz"}
              onClick={() => make("quiz")}
            />
            <label className="text-muted-foreground flex items-center justify-between gap-2 text-xs">
              Cards or questions
              <select
                value={count}
                onChange={(e) => setCount(Number(e.target.value))}
                className="bg-background h-7 rounded-md border px-2 text-xs"
              >
                {[5, 10, 15, 20, 30].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            {!selected.length && <p className="text-muted-foreground text-xs">Pick at least one source.</p>}
          </div>
        </section>
      )}

      <div className="grid gap-6 md:grid-cols-2">
        <Library
          title="Audio overviews"
          loading={audios.isPending}
          empty="No audio overviews yet."
          items={(audios.data ?? []).map((a) => ({
            id: a.id,
            href: `/w/${workspace.id}/studio/audio/${a.id}`,
            icon: AudioLines,
            title: a.title || "Audio overview",
            meta: [timeAgo(a.created_at), formatDuration(a.duration_ms)].filter(Boolean).join(" · "),
            status: a.status,
            row: a,
          }))}
          kind="audio"
        />
        <Library
          title="Flashcards and quizzes"
          loading={sets.isPending}
          empty="No flashcards or quizzes yet."
          items={(sets.data ?? []).map((s) => ({
            id: s.id,
            href: `/w/${workspace.id}/studio/sets/${s.id}`,
            icon: s.type === "quiz" ? ListChecks : Layers,
            title: s.title || (s.type === "quiz" ? "Quiz" : "Flashcards"),
            meta: [
              timeAgo(s.created_at),
              s.item_count ? `${s.item_count} ${s.type === "quiz" ? "questions" : "cards"}` : "",
              s.progress.best !== undefined ? `best ${s.progress.best}/${s.item_count}` : "",
            ]
              .filter(Boolean)
              .join(" · "),
            status: s.status,
            row: s,
          }))}
          kind="study"
        />
      </div>
    </div>
  );
}

function MakeButton({
  icon: Icon,
  title,
  description,
  disabled,
  busy,
  onClick,
}: {
  icon: typeof Layers;
  title: string;
  description: string;
  disabled: boolean;
  busy: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="hover:bg-muted/60 flex items-start gap-3 rounded-lg border p-3 text-left transition-colors disabled:pointer-events-none disabled:opacity-50"
    >
      <span className="bg-primary/10 text-primary grid size-8 shrink-0 place-items-center rounded-md">
        {busy ? <Loader2 className="size-4 animate-spin" /> : <Icon className="size-4" />}
      </span>
      <span>
        <span className="block text-sm font-medium">{title}</span>
        <span className="text-muted-foreground block text-xs">{description}</span>
      </span>
    </button>
  );
}

type LibraryItem = {
  id: string;
  href: string;
  icon: typeof Layers;
  title: string;
  meta: string;
  status: string;
  row: AudioOverview | StudySet;
};

function Library({
  title,
  loading,
  empty,
  items,
  kind,
}: {
  title: string;
  loading: boolean;
  empty: string;
  items: LibraryItem[];
  kind: "audio" | "study";
}) {
  const workspace = useCurrentWorkspace();
  const deleteAudio = useDeleteAudio(workspace.id);
  const { remove } = useStudyActions(workspace.id);
  const canEdit = atLeast(workspace.role, "editor");
  return (
    <section className="grid content-start gap-3" aria-label={title}>
      <h2 className="text-sm font-medium">{title}</h2>
      {loading ? (
        <Skeleton className="h-16" />
      ) : items.length === 0 ? (
        <p className="text-muted-foreground rounded-lg border border-dashed p-6 text-center text-sm">{empty}</p>
      ) : (
        <ul className="grid gap-2">
          {items.map((item) => (
            <li key={item.id} className="group hover:bg-muted/50 flex items-center gap-1 rounded-lg border pr-1 transition-colors">
              <Link href={item.href} className="flex min-w-0 flex-1 items-center gap-3 p-3">
                <item.icon className="text-muted-foreground size-4 shrink-0" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{item.title}</span>
                  <span className="text-muted-foreground block truncate text-xs">{item.meta}</span>
                </span>
                {item.status !== "done" && <RunStatusBadge status={item.status} />}
              </Link>
              {canEdit && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Options for ${item.title}`}
                      className={cn("text-muted-foreground opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100")}
                    >
                      <MoreHorizontal className="size-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem
                      variant="destructive"
                      onSelect={() =>
                        (kind === "audio" ? deleteAudio : remove).mutate(item.id, { onError: (e) => toast.error(e.message) })
                      }
                    >
                      <Trash2 className="size-4" /> Delete
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
