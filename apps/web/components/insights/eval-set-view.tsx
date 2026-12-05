"use client";

import { ArrowLeft, Loader2, Play, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { Delta, EvalStatus, METRIC_HELP, METRIC_LABELS, METRICS, ScoreCells, fmtScore } from "@/components/insights/eval-parts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useCurrentWorkspace } from "@/components/workspace/workspace-context";
import { useEvalActions, useEvalRun, useEvalRuns, useEvalSet, type EvalRun } from "@/hooks/use-insights";

/** "question | ideal answer" per line; the answer part is optional. */
function parseCases(text: string) {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [question, ...rest] = line.split("|");
      const reference = rest.join("|").trim();
      return { question: (question ?? "").trim(), reference: reference || null };
    })
    .filter((c) => c.question);
}

export function EvalSetView({ setId }: { setId: string }) {
  const workspace = useCurrentWorkspace();
  const router = useRouter();
  const set = useEvalSet(workspace.id, setId);
  const runs = useEvalRuns(workspace.id, setId);
  const actions = useEvalActions(workspace.id, setId);
  const [selected, setSelected] = useState<string | null>(null);
  const [compareTo, setCompareTo] = useState<string | null>(null);
  const [label, setLabel] = useState("");

  const runList = useMemo(() => runs.data ?? [], [runs.data]);
  const active = runList.some((r) => r.status === "queued" || r.status === "running");
  // Show the newest run unless one is picked.
  const shownId = selected ?? runList[0]?.id ?? null;
  const shown = useEvalRun(workspace.id, shownId);
  const other = useEvalRun(workspace.id, compareTo);

  // Live updates come as workspace events; poll as a fallback while a run is in progress.
  const { refetch: refetchRuns } = runs;
  const { refetch: refetchShown } = shown;
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => {
      void refetchRuns();
      void refetchShown();
    }, 4000);
    return () => clearInterval(t);
  }, [active, refetchRuns, refetchShown]);

  if (set.isPending) return <Skeleton className="m-10 h-96" />;
  if (!set.data) return <p className="text-muted-foreground p-10 text-sm">This eval set doesn&apos;t exist.</p>;
  const s = set.data;

  return (
    <div className="mx-auto grid max-w-6xl gap-6 p-6 md:p-10">
      <Link href={`/w/${workspace.id}/evals`} className="text-muted-foreground hover:text-foreground flex w-fit items-center gap-1 text-sm">
        <ArrowLeft className="size-4" /> Evals
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{s.name}</h1>
          <p className="text-muted-foreground mt-1 text-sm">
            {s.case_count} {s.case_count === 1 ? "question" : "questions"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Run label (optional)" className="w-48" maxLength={200} aria-label="Run label" />
          <Button
            disabled={active || !s.case_count || actions.startRun.isPending}
            onClick={() =>
              actions.startRun.mutate(label, {
                onSuccess: (run) => {
                  setSelected(run.id);
                  setLabel("");
                },
                onError: (e) => toast.error(e.message),
              })
            }
          >
            {active ? <Loader2 className="size-4 animate-spin" /> : <Play className="size-4" />} {active ? "Running…" : "Run eval"}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Delete eval set"
            onClick={() => {
              if (!window.confirm(`Delete "${s.name}" and all its runs?`)) return;
              actions.deleteSet.mutate(undefined, {
                onSuccess: () => router.push(`/w/${workspace.id}/evals`),
                onError: (e) => toast.error(e.message),
              });
            }}
          >
            <Trash2 className="size-4" />
          </Button>
        </div>
      </div>

      <Tabs defaultValue={runList.length ? "runs" : "questions"}>
        <TabsList>
          <TabsTrigger value="runs">Runs</TabsTrigger>
          <TabsTrigger value="questions">Questions</TabsTrigger>
        </TabsList>

        <TabsContent value="runs" className="grid gap-6">
          {!runList.length ? (
            <p className="text-muted-foreground text-sm">No runs yet. Add questions, then run the eval.</p>
          ) : (
            <>
              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full text-sm">
                  <thead className="bg-muted/40 text-muted-foreground text-left text-xs">
                    <tr>
                      <th className="px-3 py-2 font-medium">Run</th>
                      <th className="px-3 py-2 font-medium">Model</th>
                      <th className="px-3 py-2 font-medium">Status</th>
                      {METRICS.map((m) => (
                        <th key={m} className="px-3 py-2 text-right font-medium" title={METRIC_HELP[m]}>
                          {METRIC_LABELS[m]}
                        </th>
                      ))}
                      <th className="px-3 py-2 text-right font-medium">Compare</th>
                    </tr>
                  </thead>
                  <tbody>
                    {runList.map((r, i) => (
                      <tr
                        key={r.id}
                        className={`hover:bg-muted/30 cursor-pointer border-t ${r.id === shownId ? "bg-muted/50" : ""}`}
                        onClick={() => setSelected(r.id)}
                      >
                        <td className="px-3 py-2">
                          <button type="button" className="text-left font-medium hover:underline" aria-pressed={r.id === shownId}>
                            {r.label || `Run ${runList.length - i}`}
                          </button>
                        </td>
                        <td className="text-muted-foreground px-3 py-2 text-xs">{String(r.config.model ?? "")}</td>
                        <td className="px-3 py-2">
                          <EvalStatus run={r} />
                        </td>
                        <ScoreCells scores={r.scores} />
                        <td className="px-3 py-2 text-right">
                          {r.id !== shownId && r.status === "done" && (
                            <Button
                              size="sm"
                              variant={compareTo === r.id ? "secondary" : "ghost"}
                              onClick={(e) => {
                                e.stopPropagation();
                                setCompareTo(compareTo === r.id ? null : r.id);
                              }}
                            >
                              {compareTo === r.id ? "Comparing" : "Compare"}
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {shown.data && <RunResults run={shown.data} baseline={compareTo && compareTo !== shownId ? other.data : undefined} />}
            </>
          )}
        </TabsContent>

        <TabsContent value="questions">
          <Questions setId={setId} cases={s.cases} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function RunResults({ run, baseline }: { run: EvalRun; baseline?: EvalRun }) {
  const before = new Map((baseline?.results ?? []).map((r) => [r.case_id, r]));
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{run.label || "Run"} results</CardTitle>
        <CardDescription>
          {run.status === "queued" || run.status === "running"
            ? "Results appear here as each question is answered and scored."
            : baseline
              ? `Compared with ${baseline.label || "the earlier run"}: changes show as + or − next to each score.`
              : "After changing sources or settings, run it again and use Compare to see what changed."}
          {run.error && ` ${run.error}`}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {baseline && (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {METRICS.map((m) => (
              <div key={m} className="rounded-lg border p-3">
                <div className="text-muted-foreground text-xs">{METRIC_LABELS[m]}</div>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="text-xl font-semibold tabular-nums">{fmtScore(run.scores[m])}</span>
                  <Delta from={baseline.scores[m]} to={run.scores[m]} />
                </div>
              </div>
            ))}
          </div>
        )}
        <ol className="grid gap-3">
          {run.results.map((r, i) => {
            const prev = before.get(r.case_id);
            return (
              <li key={r.case_id} className="rounded-lg border p-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 text-sm font-medium">
                    {i + 1}. {r.question}
                  </div>
                  <dl className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                    {METRICS.map((m) => (
                      <div key={m} className="flex gap-1">
                        <dt className="text-muted-foreground">{METRIC_LABELS[m]}</dt>
                        <dd className="font-medium tabular-nums">{fmtScore(r.scores[m])}</dd>
                        {prev && <Delta from={prev.scores[m]} to={r.scores[m]} />}
                      </div>
                    ))}
                  </dl>
                </div>
                {r.error ? (
                  <p className="text-destructive mt-2 text-sm">{r.error}</p>
                ) : (
                  <details className="mt-2 text-sm">
                    <summary className="text-muted-foreground cursor-pointer text-xs">
                      Answer and {r.contexts.length} passages{r.latency_ms != null && ` · ${(r.latency_ms / 1000).toFixed(1)} s`}
                    </summary>
                    <div className="mt-2 grid gap-2">
                      <p className="whitespace-pre-wrap">{r.answer}</p>
                      {r.reference && (
                        <p className="text-muted-foreground">
                          <span className="font-medium">Ideal answer:</span> {r.reference}
                        </p>
                      )}
                      {r.contexts.map((c, j) => (
                        <blockquote key={j} className="text-muted-foreground border-l-2 pl-3 text-xs whitespace-pre-wrap">
                          [{j + 1}] {c}
                        </blockquote>
                      ))}
                    </div>
                  </details>
                )}
              </li>
            );
          })}
        </ol>
      </CardContent>
    </Card>
  );
}

function Questions({ setId, cases }: { setId: string; cases: EvalSetCases }) {
  const workspace = useCurrentWorkspace();
  const { addCases, deleteCase } = useEvalActions(workspace.id, setId);
  const [text, setText] = useState("");
  const parsed = parseCases(text);
  return (
    <div className="grid gap-4">
      <form
        className="grid gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!parsed.length) return;
          addCases.mutate(parsed, { onSuccess: () => setText(""), onError: (err) => toast.error(err.message) });
        }}
      >
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={4}
          aria-label="New questions"
          placeholder={"One question per line. Add an ideal answer after a | to score context precision and recall:\nWhat does chlorophyll absorb? | Mostly red and blue light."}
        />
        <Button type="submit" className="w-fit" disabled={!parsed.length || addCases.isPending}>
          <Plus className="size-4" /> Add {parsed.length > 1 ? `${parsed.length} questions` : "question"}
        </Button>
      </form>
      {!cases.length ? (
        <p className="text-muted-foreground text-sm">No questions yet.</p>
      ) : (
        <ol className="divide-y rounded-lg border">
          {cases.map((c, i) => (
            <li key={c.id} className="flex items-start gap-3 px-3 py-2 text-sm">
              <span className="text-muted-foreground w-6 shrink-0 tabular-nums">{i + 1}.</span>
              <div className="min-w-0 flex-1">
                <div>{c.question}</div>
                {c.reference && <div className="text-muted-foreground text-xs">Ideal answer: {c.reference}</div>}
              </div>
              <Button
                variant="ghost"
                size="icon"
                className="size-7"
                aria-label={`Delete question ${i + 1}`}
                onClick={() => deleteCase.mutate(c.id, { onError: (err) => toast.error(err.message) })}
              >
                <Trash2 className="size-3.5" />
              </Button>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

type EvalSetCases = NonNullable<ReturnType<typeof useEvalSet>["data"]>["cases"];
