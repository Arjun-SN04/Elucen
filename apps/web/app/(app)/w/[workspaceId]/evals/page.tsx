import type { Metadata } from "next";

import { EvalsHome } from "@/components/insights/evals-home";

export const metadata: Metadata = { title: "Evals · Elucen" };

export default function Page() {
  return <EvalsHome />;
}
