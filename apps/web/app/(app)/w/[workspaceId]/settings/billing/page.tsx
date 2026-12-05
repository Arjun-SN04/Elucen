import type { Metadata } from "next";
import { Suspense } from "react";

import { BillingSettings } from "@/components/workspace/billing-settings";

export const metadata: Metadata = { title: "Plan and billing" };

export default function Page() {
  return (
    <Suspense>
      <BillingSettings />
    </Suspense>
  );
}
