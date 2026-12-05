"use client";

import {
  ArrowLeft,
  BookOpenText,
  ClipboardCheck,
  FileText,
  Globe,
  Library,
  ListChecks,
  Loader2,
  NotebookPen,
  PenLine,
  Square,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { AnswerMarkdown } from "@/components/chat/answer-markdown";
import { RunStatusBadge } from "@/components/research/run-status";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { NotFoundState } from "@/components/layout/full-page-state";
import { useCurrentWorkspace } from "@/components/workspace/workspace-context";
import { isActive, useRun, useRunActions, type Step } from "@/hooks/use-studio";
import { useMe } from "@/hooks/use-workspaces";
import { atLeast } from "@/lib/roles";
import { cn } from "@/lib/utils";

type Payload = Record<string, unknown> & { node?: string };
type Result = { marker: number; title: string; location?: string; url?: string | null; snippet?: string };

const str = (v: unknown) => (typeof v === "string" ? v : "");
const list = <T,>(v: unknown) => (Array.isArray(v) ? (v as T[]) : []);

function elapsed(from: string | null | undefined, to: string | null | undefined, now: number): string {
  if (!from) return "";
  const seconds = Math.max(0, Math.round(((to ? new Date(to).getTime() : now) - new Date(from).getTime()) / 1000));
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

/** A research run: its goal, live progress against the limits, and the step timeline. */
export function RunView({ runId }: { runId: string }) {
  const workspace = useCurrentWorkspace();
  const router = useRouter();
  const query = useRun(workspace.id, runId);
  const me = useMe();
  const { cancel, remove } = useRunActions(workspace.id);
  const [now, setNow] = useState(() => Date.now());
  const active = query.data ? isActive(query.data.run.status) : false;

  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);

  if (query.isPending) {
    return (
      <div className="mx-auto grid max-w-3xl gap-4 p-6 md:p-10">
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="h-40" />
      </div>
    );
  }
  if (!query.data) return <NotFoundState title="Research run not found" href={`/w/${workspace.id}/research`} back="Back to research" />;

  const { run, steps, limits } = query.data;
  const canManage = run.created_by === me.data?.user.id || atLeast(workspace.role, "admin");
  const tokenShare = Math.min(100, Math.round((run.tokens / limits.token_budget) * 100));

  return (
    <div className="mx-auto grid max-w-3xl gap-6 p-6 md:p-10">
      <Link href={`/w/${workspace.id}/research`} className="text-muted-foreground hover:text-foreground flex w-fit items-center gap-1 text-sm">
        <ArrowLeft className="size-4" /> Research
      </Link>

      <header className="grid gap-3">
        <div className="flex items-start justify-between gap-4">
          <h1 className="text-xl font-semibold tracking-tight text-balance">{run.goal}</h1>
          <RunStatusBadge status={run.status} className="mt-1.5" />
        </div>
        <dl className="text-muted-foreground flex flex-wrap gap-x-5 gap-y-1 text-xs">
          <div>
            <dt className="sr-only">Steps</dt>
            <dd>
              {steps.length} / {limits.max_steps} steps
            </dd>
          </div>
          <div className="flex items-center gap-2">
            <dt className="sr-only">Tokens</dt>
            <dd className="flex items-center gap-2">
              {run.tokens.toLocaleString()} / {limits.token_budget.toLocaleString()} tokens
              {active && <Progress value={tokenShare} className="h-1 w-16" aria-label="Token budget used" />}
            </dd>
          </div>
          <div>
            <dt className="sr-only">Time</dt>
            <dd>
              {elapsed(run.started_at, run.finished_at, now)}
              {active && ` of ${Math.round(limits.timeout_seconds / 60)}m max`}
            </dd>
          </div>
          <div>
            <dt className="sr-only">Searches</dt>
            <dd>{run.use_web ? "Sources and web" : "Sources only"}</dd>
          </div>
        </dl>
        {canManage && (
          <div className="flex gap-2">
            {active ? (
              <Button
                variant="outline"
                size="sm"
                disabled={cancel.isPending}
                onClick={() => cancel.mutate(run.id, { onError: (e) => toast.error(e.message) })}
              >
                <Square className="size-3.5" /> Stop
              </Button>
            ) : (
              <Button
                variant="ghost"
                size="sm"
                className="text-muted-foreground"
                disabled={remove.isPending}
                onClick={() =>
                  remove.mutate(run.id, {
                    onSuccess: () => router.push(`/w/${workspace.id}/research`),
                    onError: (e) => toast.error(e.message),
                  })
                }
              >
                <Trash2 className="size-3.5" /> Delete run
              </Button>
            )}
          </div>
        )}
      </header>

      {run.result_page_id && (
        <Link
          href={`/w/${workspace.id}/pages/${run.result_page_id}`}
          className="bg-primary/5 hover:bg-primary/10 border-primary/20 flex items-center gap-3 rounded-xl border p-4 transition-colors"
        >
          <span className="bg-primary text-primary-foreground grid size-9 place-items-center rounded-lg">
            <FileText className="size-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium">Open the report</span>
            <span className="text-muted-foreground block truncate text-xs">
              {str(steps.find((s) => s.type === "final")?.payload.title) || "Saved as a page with citations"}
            </span>
          </span>
        </Link>
      )}
      {run.status === "failed" && run.error && (
        <p className="border-destructive/30 bg-destructive/5 text-destructive rounded-lg border p-3 text-sm" role="alert" data-testid="studio-error">
          {run.error}
        </p>
      )}

      <section aria-label="Steps">
        <ol className="relative grid gap-0">
          {steps.map((step, i) => (
            <StepItem key={step.id} step={step} last={i === steps.length - 1 && !active} />
          ))}
          {active && (
            <li className="flex items-center gap-3 py-2 pl-0.5" aria-live="polite">
              <span className="bg-background grid size-7 place-items-center rounded-full border">
                <Loader2 className="text-primary size-3.5 animate-spin" />
              </span>
              <span className="text-muted-foreground text-sm">{run.status === "queued" ? "Waiting to start…" : "Working…"}</span>
            </li>
          )}
        </ol>
      </section>
    </div>
  );
}

function stepView(step: Step): { icon: typeof Library; title: React.ReactNode } {
  const p = step.payload as Payload;
  const input = (p.input ?? {}) as Record<string, unknown>;
  switch (p.node) {
    case "plan":
      return { icon: ListChecks, title: "Planned the research" };
    case "search_sources":
      return step.type === "tool_call"
        ? { icon: Library, title: <>Searching your sources for &ldquo;{str(input.query)}&rdquo;</> }
        : { icon: Library, title: `Found ${list(p.results).length} new passage${list(p.results).length === 1 ? "" : "s"}` };
    case "web_search":
      return step.type === "tool_call"
        ? { icon: Globe, title: <>Searching the web for &ldquo;{str(input.query)}&rdquo;</> }
        : { icon: Globe, title: `Found ${list(p.results).length} new web page${list(p.results).length === 1 ? "" : "s"}` };
    case "read":
      if (p.tool === "fetch_url") {
        if (step.type === "tool_call") return { icon: BookOpenText, title: <>Opening {hostOf(str(input.url))}</> };
        return { icon: BookOpenText, title: p.error ? `Couldn't read the page: ${str(p.error)}` : `Read “${str(p.title)}”` };
      }
      return { icon: NotebookPen, title: list(p.notes).length ? `Took ${list(p.notes).length} notes` : "Nothing new to note" };
    case "draft":
      return { icon: PenLine, title: Number(p.revision) > 0 ? `Revised the draft (${Number(p.words)} words)` : `Wrote a draft (${Number(p.words)} words)` };
    case "critique":
      return { icon: ClipboardCheck, title: p.verdict === "revise" ? "Review: needs more work" : "Review: looks good" };
    case "finalize":
      return { icon: FileText, title: "Saved the report as a page" };
    default:
      return { icon: ListChecks, title: step.type };
  }
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function StepItem({ step, last }: { step: Step; last: boolean }) {
  const p = step.payload as Payload;
  const { icon: Icon, title } = stepView(step);
  const results = list<Result>(p.results);
  const notes = list<string>(p.notes);
  const issues = list<string>(p.issues);
  const queries = list<{ query: string; tool: string }>(p.queries);
  const outline = list<string>(p.outline);
  const tool = step.type === "tool_call";
  // A step that hit a problem (e.g. a page that wouldn't load) the agent worked around.
  const problem = !tool && Boolean(p.error);

  return (
    <li className="relative flex gap-3 pb-4">
      {!last && <span className="bg-border absolute top-7 bottom-0 left-[0.9rem] w-px" aria-hidden />}
      <span
        className={cn(
          "bg-background relative grid size-7 shrink-0 place-items-center rounded-full border",
          step.type === "final" && "bg-primary text-primary-foreground border-primary",
          problem && "border-amber-500/40 text-amber-600 dark:text-amber-400",
        )}
      >
        <Icon className="size-3.5" aria-hidden />
      </span>
      <div className="min-w-0 flex-1 pt-1">
        <p className={cn("text-sm", tool ? "text-muted-foreground" : problem ? "text-amber-700 dark:text-amber-400" : "font-medium")}>{title}</p>
        {queries.length > 0 && (
          <ul className="mt-2 grid gap-1">
            {queries.map((q, i) => (
              <li key={i} className="flex items-center gap-2 text-sm">
                {q.tool === "web" ? <Globe className="text-muted-foreground size-3.5" /> : <Library className="text-muted-foreground size-3.5" />}
                <span className="min-w-0">{q.query}</span>
              </li>
            ))}
          </ul>
        )}
        {outline.length > 0 && (
          <p className="text-muted-foreground mt-2 text-xs">Outline: {outline.join(" · ")}</p>
        )}
        {results.length > 0 && (
          <ul className="mt-2 grid gap-1.5">
            {results.map((r) => (
              <li key={r.marker} className="bg-muted/40 rounded-md px-2.5 py-1.5 text-xs">
                <span className="flex min-w-0 items-center gap-1.5 font-medium">
                  <span className="text-primary tabular-nums">[{r.marker}]</span>
                  {r.url ? (
                    <a href={r.url} target="_blank" rel="noopener noreferrer" className="truncate hover:underline">
                      {r.title}
                    </a>
                  ) : (
                    <span className="truncate">{r.title}</span>
                  )}
                  {r.location && <span className="text-muted-foreground shrink-0 font-normal">· {r.location}</span>}
                </span>
                {r.snippet && <span className="text-muted-foreground mt-0.5 line-clamp-2 block">{r.snippet}</span>}
              </li>
            ))}
          </ul>
        )}
        {notes.length > 0 && (
          <ul className="text-muted-foreground mt-2 grid list-disc gap-0.5 pl-4 text-xs">
            {notes.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
          </ul>
        )}
        {issues.length > 0 && (
          <ul className="text-muted-foreground mt-2 grid list-disc gap-0.5 pl-4 text-xs">
            {issues.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
          </ul>
        )}
        {step.type === "draft" && str(p.text) && (
          <details className="group mt-2">
            <summary className="text-primary cursor-pointer text-xs select-none">Show the draft</summary>
            <div className="bg-muted/30 mt-2 max-h-96 overflow-y-auto rounded-lg border p-3 text-sm">
              <AnswerMarkdown text={str(p.text)} citations={[]} />
            </div>
          </details>
        )}
      </div>
    </li>
  );
}
