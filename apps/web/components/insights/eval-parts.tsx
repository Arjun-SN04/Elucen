"use client";

import { ArrowDown, ArrowUp, Loader2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import type { EvalRunSummary, EvalScores } from "@/hooks/use-insights";
import { cn } from "@/lib/utils";

export const METRIC_LABELS: Record<keyof EvalScores, string> = {
  faithfulness: "Faithfulness",
  answer_relevancy: "Relevancy",
  context_precision: "Context precision",
  context_recall: "Context recall",
};

export const METRIC_HELP: Record<keyof EvalScores, string> = {
  faithfulness: "Are the answer's claims backed by the retrieved passages?",
  answer_relevancy: "Does the answer address the question?",
  context_precision: "Are the passages that matter ranked first? (needs an ideal answer)",
  context_recall: "Do the passages cover the ideal answer? (needs an ideal answer)",
};

export const METRICS = Object.keys(METRIC_LABELS) as (keyof EvalScores)[];

export const fmtScore = (v: number | null | undefined) => (v == null ? "–" : v.toFixed(2));

export function ScoreCells({ scores }: { scores?: EvalScores | null }) {
  return (
    <>
      {METRICS.map((m) => (
        <td key={m} className="px-3 py-2 text-right tabular-nums">
          {fmtScore(scores?.[m])}
        </td>
      ))}
    </>
  );
}

/** A change between runs: the sign and an arrow carry the direction, not color alone. */
export function Delta({ from, to }: { from?: number | null; to?: number | null }) {
  if (from == null || to == null) return <span className="text-muted-foreground">–</span>;
  const d = to - from;
  if (Math.abs(d) < 0.005) return <span className="text-muted-foreground tabular-nums">±0.00</span>;
  const Icon = d > 0 ? ArrowUp : ArrowDown;
  return (
    <span className={cn("inline-flex items-center gap-0.5 tabular-nums", d > 0 ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400")}>
      <Icon className="size-3" aria-hidden />
      {d > 0 ? "+" : "−"}
      {Math.abs(d).toFixed(2)}
    </span>
  );
}

export function EvalStatus({ run }: { run: EvalRunSummary }) {
  if (run.status === "queued" || run.status === "running") {
    return (
      <Badge variant="secondary" className="gap-1">
        <Loader2 className="size-3 animate-spin" aria-hidden />
        {run.status === "queued" ? "Queued" : `Running ${run.cases_done}/${run.case_count}`}
      </Badge>
    );
  }
  if (run.status === "failed") return <Badge variant="destructive">Failed</Badge>;
  return (
    <span className="text-muted-foreground text-xs">
      {new Date(run.finished_at ?? run.created_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
    </span>
  );
}
