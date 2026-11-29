import type { Metadata } from "next";

import { OpenDefaultWorkspace } from "@/components/workspace/open-default-workspace";

export const metadata: Metadata = { title: "Elucen" };

/** `/app` sends signed-in users to their last (or default) workspace. */
export default function AppPage() {
  return <OpenDefaultWorkspace />;
}
