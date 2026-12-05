"use client";

import type { Citation } from "@elucen/api-client";
import { ArrowLeft, Check, ChevronLeft, ChevronRight, Layers, ListChecks, Loader2, RotateCcw, Shuffle, Trophy, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { citationLocation, openCitation } from "@/components/chat/citation-pill";
import { RunStatusBadge } from "@/components/research/run-status";
import { SourceIcon } from "@/components/sources/source-icon";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { NotFoundState } from "@/components/layout/full-page-state";
import { useCurrentWorkspace } from "@/components/workspace/workspace-context";
import { useStudyActions, useStudySet, type StudyDetail, type StudyItem } from "@/hooks/use-studio";
import { cn } from "@/lib/utils";

/** "From <source> · p. 3": opens the source at the passage the item came from. */
function SourceLink({ citation }: { citation: StudyItem["citation"] }) {
  if (!citation) return null;
  const location = citationLocation(citation as Citation);
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        openCitation(citation as Citation);
      }}
      className="text-muted-foreground hover:text-foreground inline-flex max-w-full items-center gap-1.5 text-xs hover:underline"
    >
      <SourceIcon type={citation.source_type} />
      <span className="truncate">
        From {citation.source_title}
        {location && ` · ${location}`}
      </span>
    </button>
  );
}

/** Flashcards or a quiz, with a practice mode that records the score. */
export function StudyView({ setId }: { setId: string }) {
  const workspace = useCurrentWorkspace();
  const query = useStudySet(workspace.id, setId);
  const data = query.data;

  if (query.isPending) {
    return (
      <div className="mx-auto grid max-w-2xl gap-4 p-6 md:p-10">
        <Skeleton className="h-8 w-1/2" />
        <Skeleton className="h-64" />
      </div>
    );
  }
  if (!data) return <NotFoundState title="Study set not found" href={`/w/${workspace.id}/studio`} back="Back to Studio" />;
  const quiz = data.type === "quiz";
  const Icon = quiz ? ListChecks : Layers;

  return (
    <div className="mx-auto grid max-w-2xl gap-6 p-6 md:p-10">
      <Link href={`/w/${workspace.id}/studio`} className="text-muted-foreground hover:text-foreground flex w-fit items-center gap-1 text-sm">
        <ArrowLeft className="size-4" /> Studio
      </Link>
      <header className="flex items-start gap-3">
        <span className="bg-primary/10 text-primary grid size-10 shrink-0 place-items-center rounded-lg">
          <Icon className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold tracking-tight">{data.title || (quiz ? "Quiz" : "Flashcards")}</h1>
          <p className="text-muted-foreground text-xs">
            {data.item_count ? `${data.item_count} ${quiz ? "questions" : "cards"} · ` : ""}
            {data.source_ids.length} source{data.source_ids.length === 1 ? "" : "s"}
            {data.progress.best !== undefined && ` · best ${data.progress.best}/${data.item_count}`}
            {data.progress.attempts ? ` · ${data.progress.attempts} practice${data.progress.attempts === 1 ? "" : "s"}` : ""}
          </p>
        </div>
        {data.status !== "done" && <RunStatusBadge status={data.status} className="mt-1" />}
      </header>

      {data.status === "failed" && (
        <p className="border-destructive/30 bg-destructive/5 text-destructive rounded-lg border p-3 text-sm" role="alert" data-testid="studio-error">
          {data.error || "This set couldn't be made."}
        </p>
      )}
      {(data.status === "queued" || data.status === "running") && (
        <div className="text-muted-foreground flex items-center gap-2 rounded-lg border border-dashed p-4 text-sm" aria-live="polite">
          <Loader2 className="text-primary size-4 animate-spin" /> Writing {quiz ? "questions" : "cards"} from your sources…
        </div>
      )}
      {data.status === "done" && (quiz ? <QuizPractice set={data} /> : <FlashcardPractice set={data} />)}
    </div>
  );
}

function useSaveScore(set: StudyDetail) {
  const workspace = useCurrentWorkspace();
  const { practice } = useStudyActions(workspace.id);
  return useCallback(
    (score: number) => practice.mutate({ id: set.id, score }, { onError: (e) => toast.error(e.message) }),
    [practice, set.id],
  );
}

function shuffled<T>(items: T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

// ---------------------------------------------------------------------------- flashcards

function FlashcardPractice({ set }: { set: StudyDetail }) {
  const save = useSaveScore(set);
  const [order, setOrder] = useState(() => set.items.map((_, i) => i));
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [known, setKnown] = useState<Record<number, boolean>>({});
  const [finished, setFinished] = useState(false);
  const card = set.items[order[index]!]!;
  const answered = Object.keys(known).length;

  const go = useCallback(
    (delta: number) => {
      setIndex((i) => Math.min(order.length - 1, Math.max(0, i + delta)));
      setFlipped(false);
    },
    [order.length],
  );

  function mark(value: boolean) {
    const next = { ...known, [order[index]!]: value };
    setKnown(next);
    if (Object.keys(next).length === order.length) {
      const score = Object.values(next).filter(Boolean).length;
      setFinished(true);
      save(score);
    } else {
      // Move to the next card not yet marked.
      const nextIndex = order.findIndex((k, i) => i > index && next[k] === undefined);
      setIndex(nextIndex === -1 ? order.findIndex((k) => next[k] === undefined) : nextIndex);
      setFlipped(false);
    }
  }

  function restart(onlyMissed: boolean) {
    const base = onlyMissed ? order.filter((k) => known[k] === false) : set.items.map((_, i) => i);
    setOrder(base.length ? base : set.items.map((_, i) => i));
    setKnown({});
    setIndex(0);
    setFlipped(false);
    setFinished(false);
  }

  useEffect(() => {
    if (finished) return;
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, [contenteditable=true], button, [role=dialog]")) return;
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        setFlipped((f) => !f);
      } else if (e.key === "ArrowRight") go(1);
      else if (e.key === "ArrowLeft") go(-1);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [finished, go]);

  if (finished) {
    const score = Object.values(known).filter(Boolean).length;
    const missed = order.length - score;
    return (
      <Result score={score} total={order.length} label="cards known">
        {missed > 0 && (
          <Button variant="outline" onClick={() => restart(true)}>
            <RotateCcw className="size-4" /> Practise the {missed} missed
          </Button>
        )}
        <Button onClick={() => restart(false)}>
          <RotateCcw className="size-4" /> Start again
        </Button>
      </Result>
    );
  }

  return (
    <div className="grid gap-4">
      <div className="flex items-center gap-3">
        <Progress value={(answered / order.length) * 100} className="h-1.5 flex-1" aria-label="Cards marked" />
        <span className="text-muted-foreground text-xs tabular-nums">
          {index + 1} / {order.length}
        </span>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Shuffle"
          onClick={() => {
            setOrder(shuffled(order));
            setIndex(0);
            setFlipped(false);
          }}
        >
          <Shuffle className="size-4" />
        </Button>
      </div>

      <div className="[perspective:1200px]">
        <button
          type="button"
          onClick={() => setFlipped((f) => !f)}
          aria-label={flipped ? "Show the question" : "Show the answer"}
          className={cn(
            "relative grid min-h-64 w-full transition-transform duration-500 [transform-style:preserve-3d] motion-reduce:transition-none",
            flipped && "[transform:rotateY(180deg)]",
          )}
        >
          <span className="bg-card absolute inset-0 grid place-items-center rounded-2xl border p-8 shadow-sm [backface-visibility:hidden]">
            <span className="grid gap-3 text-center">
              <span className="text-muted-foreground text-xs font-medium tracking-wide uppercase">Question</span>
              <span className="text-lg font-medium text-balance">{card.front}</span>
            </span>
          </span>
          <span className="bg-primary/5 border-primary/20 absolute inset-0 grid place-items-center rounded-2xl border p-8 shadow-sm [backface-visibility:hidden] [transform:rotateY(180deg)]">
            <span className="grid gap-3 text-center">
              <span className="text-muted-foreground text-xs font-medium tracking-wide uppercase">Answer</span>
              <span className="text-base leading-relaxed text-balance">{card.back}</span>
            </span>
          </span>
        </button>
      </div>
      <div className="flex min-h-5 justify-center">
        <SourceLink citation={card.citation} />
      </div>

      <div className="flex items-center justify-between gap-2">
        <Button variant="ghost" size="icon" aria-label="Previous card" onClick={() => go(-1)} disabled={index === 0}>
          <ChevronLeft className="size-5" />
        </Button>
        {flipped ? (
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => mark(false)}>
              <X className="size-4" /> Still learning
            </Button>
            <Button onClick={() => mark(true)}>
              <Check className="size-4" /> Got it
            </Button>
          </div>
        ) : (
          <p className="text-muted-foreground text-xs">Click the card or press Space to flip</p>
        )}
        <Button variant="ghost" size="icon" aria-label="Next card" onClick={() => go(1)} disabled={index === order.length - 1}>
          <ChevronRight className="size-5" />
        </Button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------- quiz

function QuizPractice({ set }: { set: StudyDetail }) {
  const save = useSaveScore(set);
  const [attempt, setAttempt] = useState(0);
  const questions = useMemo(() => set.items.map((q, i) => ({ ...q, key: `${attempt}-${i}` })), [set.items, attempt]);
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<(number | null)[]>(() => set.items.map(() => null));
  const [finished, setFinished] = useState(false);
  const q = questions[index]!;
  const chosen = answers[index] ?? null;
  const score = answers.filter((a, i) => a !== null && a === questions[i]!.answer).length;

  function choose(option: number) {
    if (chosen !== null) return;
    setAnswers((cur) => cur.map((a, i) => (i === index ? option : a)));
  }

  function next() {
    if (index < questions.length - 1) {
      setIndex(index + 1);
      return;
    }
    setFinished(true);
    save(score);
  }

  function restart() {
    setAttempt((a) => a + 1);
    setAnswers(set.items.map(() => null));
    setIndex(0);
    setFinished(false);
  }

  if (finished) {
    return (
      <div className="grid gap-6">
        <Result score={score} total={questions.length} label="correct">
          <Button onClick={restart}>
            <RotateCcw className="size-4" /> Try again
          </Button>
        </Result>
        <ol className="grid gap-3" aria-label="Review">
          {questions.map((item, i) => {
            const right = answers[i] === item.answer;
            return (
              <li key={item.key} className="rounded-lg border p-3">
                <p className="flex gap-2 text-sm font-medium">
                  {right ? <Check className="mt-0.5 size-4 shrink-0 text-emerald-600" /> : <X className="text-destructive mt-0.5 size-4 shrink-0" />}
                  {item.question}
                </p>
                {!right && (
                  <p className="text-muted-foreground mt-1 pl-6 text-sm">
                    Answer: <span className="text-foreground">{item.options?.[item.answer ?? 0]}</span>
                  </p>
                )}
                <div className="mt-1 pl-6">
                  <SourceLink citation={item.citation} />
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    );
  }

  return (
    <div className="grid gap-4">
      <div className="flex items-center gap-3">
        <Progress value={(index / questions.length) * 100} className="h-1.5 flex-1" aria-label="Quiz progress" />
        <span className="text-muted-foreground text-xs tabular-nums">
          {index + 1} / {questions.length}
        </span>
      </div>
      <fieldset className="bg-card grid gap-4 rounded-2xl border p-6 shadow-sm">
        <legend className="sr-only">Question {index + 1}</legend>
        <p className="text-lg font-medium text-balance">{q.question}</p>
        <div className="grid gap-2" role="radiogroup" aria-label="Options">
          {(q.options ?? []).map((option, i) => {
            const isAnswer = i === q.answer;
            const isChosen = i === chosen;
            return (
              <button
                key={i}
                type="button"
                role="radio"
                aria-checked={isChosen}
                disabled={chosen !== null}
                onClick={() => choose(i)}
                className={cn(
                  "flex items-start gap-3 rounded-lg border p-3 text-left text-sm transition-colors",
                  chosen === null && "hover:bg-muted/60",
                  chosen !== null && isAnswer && "border-emerald-500/60 bg-emerald-500/10",
                  chosen !== null && isChosen && !isAnswer && "border-destructive/60 bg-destructive/10",
                  chosen !== null && !isAnswer && !isChosen && "opacity-60",
                )}
              >
                <span className="bg-muted grid size-6 shrink-0 place-items-center rounded-full text-xs font-medium">
                  {chosen !== null && isAnswer ? <Check className="size-3.5 text-emerald-600" /> : chosen !== null && isChosen ? <X className="text-destructive size-3.5" /> : String.fromCharCode(65 + i)}
                </span>
                <span className="pt-0.5">{option}</span>
              </button>
            );
          })}
        </div>
        {chosen !== null && (
          <div className="grid gap-2 border-t pt-3" aria-live="polite">
            <p className={cn("text-sm font-medium", chosen === q.answer ? "text-emerald-600 dark:text-emerald-400" : "text-destructive")}>
              {chosen === q.answer ? "Correct" : "Not quite"}
            </p>
            {q.explanation && <p className="text-muted-foreground text-sm">{q.explanation}</p>}
            <SourceLink citation={q.citation} />
          </div>
        )}
      </fieldset>
      <div className="flex justify-end">
        <Button onClick={next} disabled={chosen === null}>
          {index < questions.length - 1 ? (
            <>
              Next <ChevronRight className="size-4" />
            </>
          ) : (
            "See your score"
          )}
        </Button>
      </div>
    </div>
  );
}

function Result({ score, total, label, children }: { score: number; total: number; label: string; children: React.ReactNode }) {
  const share = total ? Math.round((score / total) * 100) : 0;
  return (
    <div className="bg-card grid justify-items-center gap-3 rounded-2xl border p-8 text-center shadow-sm" role="status">
      <Trophy className={cn("size-8", share >= 80 ? "text-amber-500" : "text-muted-foreground")} aria-hidden />
      <p className="text-3xl font-semibold tabular-nums">
        {score} / {total}
      </p>
      <p className="text-muted-foreground text-sm">
        {label} · {share}%
      </p>
      <div className="flex flex-wrap justify-center gap-2 pt-2">{children}</div>
    </div>
  );
}
