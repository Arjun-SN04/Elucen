"use client";

import { ArrowLeft, Check, CreditCard, ExternalLink, Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { useCurrentWorkspace } from "@/components/workspace/workspace-context";
import { useBilling, useBillingRedirect, type Billing, type PlanName } from "@/hooks/use-billing";
import { cn } from "@/lib/utils";

const PLAN_INFO: Record<PlanName, { name: string; blurb: string }> = {
  free: { name: "Free", blurb: "For trying Elucen and small personal projects." },
  pro: { name: "Pro", blurb: "For heavy personal use and small teams." },
  team: { name: "Team", blurb: "For organizations with many sources and people." },
};

const num = (n: number) => n.toLocaleString();

function storage(mb: number): string {
  if (mb >= 1000) return `${(mb / 1000).toLocaleString(undefined, { maximumFractionDigits: 1 })} GB`;
  if (mb > 0 && mb < 1) return `${Math.max(1, Math.round(mb * 1024))} KB`;
  return `${num(Math.round(mb))} MB`;
}

function Meter({ label, used, max, format = num }: { label: string; used: number; max: number; format?: (n: number) => string }) {
  const share = max ? Math.min(100, (used / max) * 100) : 0;
  return (
    <div className="grid gap-1.5">
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span>{label}</span>
        <span className={cn("text-muted-foreground tabular-nums", share >= 100 && "text-destructive font-medium")}>
          {format(used)} / {format(max)}
        </span>
      </div>
      <Progress
        value={share}
        aria-label={`${label}: ${format(used)} of ${format(max)}`}
        className={cn("h-1.5", share >= 90 && "[&>div]:bg-destructive")}
      />
    </div>
  );
}

/** Plan summary for the main settings page. */
export function PlanSummary() {
  const workspace = useCurrentWorkspace();
  const billing = useBilling(workspace.id);
  const b = billing.data;
  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div className="grid gap-1.5">
          <CardTitle className="text-base">Plan</CardTitle>
          <CardDescription>
            {b ? `${PLAN_INFO[b.plan].name} plan · ${num(b.usage.monthly_ai_tokens)} of ${num(b.limits.monthly_ai_tokens)} AI tokens used this month` : "Loading…"}
          </CardDescription>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link href={`/w/${workspace.id}/settings/billing`}>
            <CreditCard className="size-4" /> Plan and billing
          </Link>
        </Button>
      </CardHeader>
    </Card>
  );
}

/** Plan, usage against its limits, and upgrading or managing the subscription through Stripe. */
export function BillingSettings() {
  const workspace = useCurrentWorkspace();
  const billing = useBilling(workspace.id);
  const { checkout, portal } = useBillingRedirect(workspace.id);
  const params = useSearchParams();
  const router = useRouter();
  const isOwner = workspace.role === "owner";

  useEffect(() => {
    const result = params.get("checkout");
    if (!result) return;
    if (result === "success") toast.success("Thanks! Your plan will update in a moment.");
    // The webhook may land just after the redirect back.
    const t = setTimeout(() => void billing.refetch(), 2500);
    router.replace(`/w/${workspace.id}/settings/billing`);
    return () => clearTimeout(t);
  }, [params, router, workspace.id, billing]);

  return (
    <div className="mx-auto grid max-w-4xl gap-6 p-6 md:p-10">
      <Link href={`/w/${workspace.id}/settings`} className="text-muted-foreground hover:text-foreground flex w-fit items-center gap-1 text-sm">
        <ArrowLeft className="size-4" /> Settings
      </Link>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Plan and billing</h1>
        <p className="text-muted-foreground mt-1 text-sm">What this workspace can hold and use each month.</p>
      </div>

      {billing.isPending ? (
        <Skeleton className="h-56" />
      ) : !billing.data ? (
        <p className="text-muted-foreground text-sm">Couldn&apos;t load billing right now.</p>
      ) : (
        <>
          <CurrentPlan b={billing.data} isOwner={isOwner} portalBusy={portal.isPending} onPortal={() => portal.mutate(undefined, { onError: (e) => toast.error(e.message) })} />
          <section aria-labelledby="plans-heading" className="grid gap-3">
            <h2 id="plans-heading" className="text-sm font-medium">
              Plans
            </h2>
            <div className="grid gap-3 md:grid-cols-3">
              {billing.data.plans.map((p) => {
                const current = p.plan === billing.data.plan;
                const subscribed = Boolean(billing.data.subscription);
                return (
                  <Card key={p.plan} className={cn("flex flex-col", current && "border-primary ring-primary/20 ring-2")}>
                    <CardHeader>
                      <CardTitle className="flex items-center justify-between text-base">
                        {PLAN_INFO[p.plan].name}
                        {current && <span className="text-primary text-xs font-medium">Current plan</span>}
                      </CardTitle>
                      <CardDescription>{PLAN_INFO[p.plan].blurb}</CardDescription>
                    </CardHeader>
                    <CardContent className="flex flex-1 flex-col gap-4">
                      <ul className="grid gap-1.5 text-sm">
                        {[
                          `${num(p.limits.sources)} sources`,
                          `${storage(p.limits.storage_mb)} of storage`,
                          `${num(p.limits.monthly_ai_tokens)} AI tokens a month`,
                          `${num(p.limits.members)} members`,
                        ].map((f) => (
                          <li key={f} className="flex items-center gap-2">
                            <Check className="text-primary size-3.5 shrink-0" aria-hidden /> {f}
                          </li>
                        ))}
                      </ul>
                      <div className="mt-auto">
                        {p.plan !== "free" && !current && isOwner && p.available && (
                          subscribed ? (
                            <Button variant="outline" className="w-full" onClick={() => portal.mutate(undefined, { onError: (e) => toast.error(e.message) })} disabled={portal.isPending}>
                              Switch in billing portal
                            </Button>
                          ) : (
                            <Button
                              className="w-full"
                              disabled={checkout.isPending}
                              onClick={() => checkout.mutate(p.plan as "pro" | "team", { onError: (e) => toast.error(e.message) })}
                            >
                              {checkout.isPending && checkout.variables === p.plan && <Loader2 className="size-4 animate-spin" />}
                              Upgrade to {PLAN_INFO[p.plan].name}
                            </Button>
                          )
                        )}
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
            {!billing.data.enabled && (
              <p className="text-muted-foreground text-xs">Paid plans aren&apos;t available on this server (Stripe isn&apos;t set up).</p>
            )}
            {billing.data.enabled && !isOwner && <p className="text-muted-foreground text-xs">Only the workspace owner can change the plan.</p>}
          </section>
        </>
      )}
    </div>
  );
}

function CurrentPlan({ b, isOwner, portalBusy, onPortal }: { b: Billing; isOwner: boolean; portalBusy: boolean; onPortal: () => void }) {
  const sub = b.subscription;
  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div className="grid gap-1.5">
          <CardTitle className="text-base">{PLAN_INFO[b.plan].name} plan</CardTitle>
          <CardDescription>
            {sub?.current_period_end
              ? `${sub.cancel_at_period_end ? "Ends" : "Renews"} on ${new Date(sub.current_period_end).toLocaleDateString(undefined, { dateStyle: "medium" })}`
              : "No subscription"}
            {sub?.status && sub.status !== "active" && ` · ${sub.status.replace("_", " ")}`}
          </CardDescription>
        </div>
        {isOwner && sub && (
          <Button variant="outline" size="sm" onClick={onPortal} disabled={portalBusy}>
            {portalBusy ? <Loader2 className="size-4 animate-spin" /> : <ExternalLink className="size-4" />} Manage billing
          </Button>
        )}
      </CardHeader>
      <CardContent className="grid gap-4 sm:grid-cols-2">
        <Meter label="Sources" used={b.usage.sources} max={b.limits.sources} />
        <Meter label="Storage" used={b.usage.storage_mb} max={b.limits.storage_mb} format={storage} />
        <Meter label="AI tokens this month" used={b.usage.monthly_ai_tokens} max={b.limits.monthly_ai_tokens} />
        <Meter label="Members and invitations" used={b.usage.members} max={b.limits.members} />
      </CardContent>
    </Card>
  );
}
