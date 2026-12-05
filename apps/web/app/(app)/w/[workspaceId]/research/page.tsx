import type { Metadata } from "next";

import { ResearchHome } from "@/components/research/research-home";

export const metadata: Metadata = { title: "Research · Elucen" };

export default function Page() {
  return <ResearchHome />;
}
