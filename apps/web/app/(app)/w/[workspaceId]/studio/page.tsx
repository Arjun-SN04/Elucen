import type { Metadata } from "next";

import { StudioHome } from "@/components/studio/studio-home";

export const metadata: Metadata = { title: "Studio · Elucen" };

export default function Page() {
  return <StudioHome />;
}
