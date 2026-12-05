"use client";

import { useMutation, useQuery } from "@tanstack/react-query";

import { api, unwrap, type Schemas } from "@/lib/api";

export type Billing = Schemas["BillingOut"];
export type PlanName = Billing["plan"];

export const billingKeys = { detail: (wid: string) => ["workspaces", wid, "billing"] as const };

const ws = (wid: string) => ({ params: { path: { workspace_id: wid } } });

export function useBilling(wid: string) {
  return useQuery({
    queryKey: billingKeys.detail(wid),
    queryFn: async () => unwrap(await api.GET("/v1/workspaces/{workspace_id}/billing", ws(wid))),
  });
}

/** Go to Stripe Checkout or the Customer Portal (a full-page redirect). */
export function useBillingRedirect(wid: string) {
  const checkout = useMutation({
    mutationFn: async (plan: "pro" | "team") =>
      unwrap(await api.POST("/v1/workspaces/{workspace_id}/billing/checkout", { ...ws(wid), body: { plan } })),
    onSuccess: ({ url }) => window.location.assign(url),
  });
  const portal = useMutation({
    mutationFn: async () => unwrap(await api.POST("/v1/workspaces/{workspace_id}/billing/portal", ws(wid))),
    onSuccess: ({ url }) => window.location.assign(url),
  });
  return { checkout, portal };
}
