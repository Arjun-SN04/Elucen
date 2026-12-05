"use client";

import { FlaskConical, Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { EvalStatus, ScoreCells, METRIC_LABELS } from "@/components/insights/eval-parts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useCurrentWorkspace } from "@/components/workspace/workspace-context";
import { useEvalActions, useEvalSets } from "@/hooks/use-insights";
import { atLeast } from "@/lib/roles";

/** Admins: eval sets of test questions, and how the latest run of each scored. */
export function EvalsHome() {
  const workspace = useCurrentWorkspace();
  const router = useRouter();
  const sets = useEvalSets(workspace.id);
  const { createSet } = useEvalActions(workspace.id);
  const [name, setName] = useState("");

  if (!atLeast(workspace.role, "admin")) {
    return <p className="text-muted-foreground p-10 text-sm">Only admins can run evaluations.</p>;
  }

  return (
    <div className="mx-auto grid max-w-5xl gap-6 p-6 md:p-10">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
          <FlaskConical className="text-primary size-6" aria-hidden /> Evals
        </h1>
        <p className="text-muted-foreground mt-1 max-w-2xl text-sm">
          Test how well Elucen answers from your sources. Write test questions (with ideal answers if you have them), run
          them, and compare runs after changing sources or settings. Scores come from Ragas and range from 0 to 1.
        </p>
      </div>

      <form
        className="flex max-w-lg gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          createSet.mutate(
            { name: name.trim(), description: "" },
            {
              onSuccess: (s) => router.push(`/w/${workspace.id}/evals/${s.id}`),
              onError: (err) => toast.error(err.message),
            },
          );
        }}
      >
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="New eval set name" maxLength={200} aria-label="New eval set name" />
        <Button type="submit" disabled={!name.trim() || createSet.isPending}>
          {createSet.isPending && <Loader2 className="size-4 animate-spin" />} Create set
        </Button>
      </form>

      {sets.isPending ? (
        <Skeleton className="h-40" />
      ) : !sets.data?.length ? (
        <p className="text-muted-foreground text-sm">No eval sets yet.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-muted-foreground text-left text-xs">
              <tr>
                <th className="px-3 py-2 font-medium">Set</th>
                <th className="px-3 py-2 font-medium">Questions</th>
                <th className="px-3 py-2 font-medium">Latest run</th>
                {Object.values(METRIC_LABELS).map((l) => (
                  <th key={l} className="px-3 py-2 text-right font-medium">
                    {l}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sets.data.map((s) => (
                <tr key={s.id} className="hover:bg-muted/30 border-t">
                  <td className="px-3 py-2">
                    <Link href={`/w/${workspace.id}/evals/${s.id}`} className="font-medium hover:underline">
                      {s.name}
                    </Link>
                  </td>
                  <td className="px-3 py-2 tabular-nums">{s.case_count}</td>
                  <td className="px-3 py-2">{s.latest_run ? <EvalStatus run={s.latest_run} /> : <span className="text-muted-foreground">Never run</span>}</td>
                  <ScoreCells scores={s.latest_run?.scores} />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
