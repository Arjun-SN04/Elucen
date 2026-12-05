import type { Metadata } from "next";

import { StudyView } from "@/components/studio/study-view";

export const metadata: Metadata = { title: "Study · Elucen" };

export default async function Page({ params }: { params: Promise<{ setId: string }> }) {
  const { setId } = await params;
  return <StudyView setId={setId} />;
}
