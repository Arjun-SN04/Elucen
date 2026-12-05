"use client";

import { BarChart3, ThumbsDown, SearchX } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useCurrentWorkspace } from "@/components/workspace/workspace-context";
import { useAnalytics, type Analytics } from "@/hooks/use-insights";
import { atLeast } from "@/lib/roles";
import { cn } from "@/lib/utils";

const RANGES = [7, 30, 90] as const;
const num = (n: number) => n.toLocaleString();
const dayLabel = (iso: string, opts: Intl.DateTimeFormatOptions) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, opts);

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="bg-card rounded-lg border p-4">
      <div className="text-muted-foreground text-xs">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div>
      {hint && <div className="text-muted-foreground mt-0.5 text-xs">{hint}</div>}
    </div>
  );
}

/** Questions per day: one series, so no legend; hover a day for its count; a table view below. */
function QuestionsChart({ data }: { data: Analytics["per_day"] }) {
  const max = Math.max(1, ...data.map((d) => d.questions));
  const tickEvery = data.length > 31 ? 14 : data.length > 7 ? 7 : 1;
  return (
    <div>
      <div className="flex h-40 items-end gap-[2px] border-b" role="img" aria-label="Questions asked per day">
        {data.map((d) => (
          <div key={d.day} className="group relative flex h-full flex-1 items-end">
            <div
              className="bg-primary group-hover:bg-primary/80 w-full rounded-t-[4px] transition-colors"
              style={{ height: d.questions ? `${Math.max(2, (d.questions / max) * 100)}%` : 0 }}
            />
            <div className="bg-popover text-popover-foreground pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 rounded-md border px-2 py-1 text-xs whitespace-nowrap shadow-sm group-hover:block">
              {dayLabel(d.day, { month: "short", day: "numeric" })}: <span className="font-medium">{num(d.questions)}</span>
            </div>
          </div>
        ))}
      </div>
      <div className="text-muted-foreground mt-1 flex gap-[2px] text-[11px]">
        {data.map((d, i) => (
          <div key={d.day} className="flex-1 overflow-visible whitespace-nowrap">
            {i % tickEvery === 0 ? dayLabel(d.day, { month: "short", day: "numeric" }) : ""}
          </div>
        ))}
      </div>
      <details className="mt-3 text-sm">
        <summary className="text-muted-foreground cursor-pointer text-xs">Show as a table</summary>
        <table className="mt-2 w-full max-w-xs text-xs">
          <thead>
            <tr className="text-muted-foreground text-left">
              <th className="py-1 font-normal">Day</th>
              <th className="py-1 text-right font-normal">Questions</th>
            </tr>
          </thead>
          <tbody>
            {data.map((d) => (
              <tr key={d.day} className="border-t">
                <td className="py-1">{dayLabel(d.day, { dateStyle: "medium" })}</td>
                <td className="py-1 text-right tabular-nums">{d.questions}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}

/** Admins: how the workspace is used, which sources answers lean on, and what it couldn't answer. */
export function AnalyticsView() {
  const workspace = useCurrentWorkspace();
  const [days, setDays] = useState<(typeof RANGES)[number]>(30);
  const analytics = useAnalytics(workspace.id, days);
  const a = analytics.data;

  if (!atLeast(workspace.role, "admin")) {
    return <p className="text-muted-foreground p-10 text-sm">Only admins can see analytics.</p>;
  }
  const rated = a ? a.thumbs_up + a.thumbs_down : 0;
  const topMax = Math.max(1, ...(a?.top_sources ?? []).map((s) => s.answers));

  return (
    <div className="mx-auto grid max-w-5xl gap-6 p-6 md:p-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
            <BarChart3 className="text-primary size-6" aria-hidden /> Analytics
          </h1>
          <p className="text-muted-foreground mt-1 text-sm">Questions asked in this workspace and how well they were answered.</p>
        </div>
        <div className="flex rounded-md border p-0.5" role="group" aria-label="Time range">
          {RANGES.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setDays(r)}
              aria-pressed={days === r}
              className={cn(
                "rounded px-3 py-1 text-sm transition-colors",
                days === r ? "bg-secondary font-medium" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {r} days
            </button>
          ))}
        </div>
      </div>

      {!a ? (
        <Skeleton className="h-96" />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Questions" value={num(a.questions)} hint={`in ${num(a.conversations)} ${a.conversations === 1 ? "conversation" : "conversations"}`} />
            <Stat label="People asking" value={num(a.askers)} />
            <Stat
              label="Rated helpful"
              value={rated ? `${Math.round((a.thumbs_up / rated) * 100)}%` : "–"}
              hint={rated ? `${num(a.thumbs_up)} of ${num(rated)} rated answers` : "No ratings yet"}
            />
            <Stat
              label="Average answer time"
              value={a.avg_latency_ms != null ? `${(a.avg_latency_ms / 1000).toFixed(1)} s` : "–"}
            />
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Questions per day</CardTitle>
            </CardHeader>
            <CardContent>
              <QuestionsChart data={a.per_day} />
            </CardContent>
          </Card>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Most-cited sources</CardTitle>
                <CardDescription>By the number of answers that cite them.</CardDescription>
              </CardHeader>
              <CardContent>
                {a.top_sources.length === 0 ? (
                  <p className="text-muted-foreground text-sm">No cited answers in this period.</p>
                ) : (
                  <ol className="grid gap-3">
                    {a.top_sources.map((s) => (
                      <li key={s.source_id} className="grid gap-1">
                        <div className="flex items-baseline justify-between gap-3 text-sm">
                          <Link
                            href={`/w/${workspace.id}/sources/${s.source_id}`}
                            className="truncate hover:underline"
                          >
                            {s.title}
                          </Link>
                          <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
                            {num(s.answers)} {s.answers === 1 ? "answer" : "answers"}
                          </span>
                        </div>
                        <div className="bg-muted h-1.5 rounded-full">
                          <div
                            className="bg-primary h-full rounded-full"
                            style={{ width: `${(s.answers / topMax) * 100}%` }}
                          />
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Unanswered questions</CardTitle>
                <CardDescription>
                  {a.unanswered_count
                    ? `${num(a.unanswered_count)} answers found nothing in the sources or were marked unhelpful. Adding sources on these topics helps.`
                    : "Every question found an answer in the sources."}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ul className="grid gap-2">
                  {a.unanswered.map((u, i) => (
                    <li key={`${u.asked_at}-${i}`} className="flex items-start gap-2 text-sm">
                      {u.reason === "thumbs_down" ? (
                        <ThumbsDown className="text-muted-foreground mt-0.5 size-3.5 shrink-0" aria-label="Marked unhelpful" />
                      ) : (
                        <SearchX className="text-muted-foreground mt-0.5 size-3.5 shrink-0" aria-label="Nothing found" />
                      )}
                      <span className="min-w-0 flex-1">{u.question}</span>
                      <span className="text-muted-foreground shrink-0 text-xs">
                        {new Date(u.asked_at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                      </span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
