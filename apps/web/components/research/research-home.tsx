"use client";

import { ArrowRight, Globe, Loader2, Telescope } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { RunStatusBadge } from "@/components/research/run-status";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useCurrentWorkspace } from "@/components/workspace/workspace-context";
import { useRuns, useStartResearch } from "@/hooks/use-studio";
import { atLeast } from "@/lib/roles";
import { timeAgo } from "@/lib/time";

const EXAMPLES = [
  "Compare the main approaches in my sources and where they disagree",
  "What has changed in this field over the last two years?",
  "Write a briefing on the key risks mentioned across my documents",
];

/** Start a research run and see past runs. */
export function ResearchHome() {
  const workspace = useCurrentWorkspace();
  const router = useRouter();
  const runs = useRuns(workspace.id);
  const start = useStartResearch(workspace.id);
  const [goal, setGoal] = useState("");
  const [useWeb, setUseWeb] = useState(true);
  const canEdit = atLeast(workspace.role, "editor");

  function submit() {
    const text = goal.trim();
    if (text.length < 5) return;
    start.mutate(
      { goal: text, use_web: useWeb },
      {
        onSuccess: (run) => router.push(`/w/${workspace.id}/research/${run.id}`),
        onError: (e) => toast.error(e.message),
      },
    );
  }

  return (
    <div className="mx-auto grid max-w-3xl gap-8 p-6 md:p-10">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
          <Telescope className="text-primary size-6" aria-hidden /> Research
        </h1>
        <p className="text-muted-foreground mt-1 text-sm">
          An agent plans searches, reads your sources and the web, drafts a report, checks it, and saves it as a page with
          citations. You can watch every step.
        </p>
      </div>

      {canEdit && (
        <form
          className="bg-card grid gap-3 rounded-xl border p-4 shadow-xs"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <label htmlFor="research-goal" className="text-sm font-medium">
            What should it research?
          </label>
          <Textarea
            id="research-goal"
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                submit();
              }
            }}
            placeholder="e.g. Summarize the evidence on spaced repetition, and what my lecture notes add to it"
            className="min-h-24 resize-y"
            maxLength={2000}
            disabled={start.isPending}
          />
          <div className="flex flex-wrap gap-1.5">
            {EXAMPLES.map((ex) => (
              <button
                key={ex}
                type="button"
                onClick={() => setGoal(ex)}
                className="text-muted-foreground hover:text-foreground hover:bg-muted rounded-full border px-2.5 py-1 text-xs transition-colors"
              >
                {ex}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="text-muted-foreground flex items-center gap-2 text-sm">
              <Switch checked={useWeb} onCheckedChange={setUseWeb} aria-label="Search the web too" />
              <Globe className="size-4" aria-hidden /> Search the web too
            </label>
            <Button type="submit" disabled={start.isPending || goal.trim().length < 5}>
              {start.isPending ? <Loader2 className="size-4 animate-spin" /> : <Telescope className="size-4" />} Start research
            </Button>
          </div>
        </form>
      )}

      <section aria-labelledby="runs-heading" className="grid gap-3">
        <h2 id="runs-heading" className="text-sm font-medium">
          Runs
        </h2>
        {runs.isPending ? (
          <div className="grid gap-2">
            <Skeleton className="h-16" />
            <Skeleton className="h-16" />
          </div>
        ) : !runs.data?.length ? (
          <p className="text-muted-foreground rounded-lg border border-dashed p-6 text-center text-sm">No research runs yet.</p>
        ) : (
          <ul className="grid gap-2">
            {runs.data.map((run) => (
              <li key={run.id}>
                <Link
                  href={`/w/${workspace.id}/research/${run.id}`}
                  className="hover:bg-muted/50 group flex items-center gap-3 rounded-lg border p-3 transition-colors"
                >
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 text-sm font-medium">{run.goal}</p>
                    <p className="text-muted-foreground mt-0.5 text-xs">
                      {timeAgo(run.created_at)}
                      {run.use_web ? " · sources and web" : " · sources only"}
                    </p>
                  </div>
                  <RunStatusBadge status={run.status} />
                  <ArrowRight className="text-muted-foreground size-4 opacity-0 transition-opacity group-hover:opacity-100" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
