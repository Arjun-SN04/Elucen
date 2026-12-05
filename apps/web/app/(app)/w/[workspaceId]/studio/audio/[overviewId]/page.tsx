import type { Metadata } from "next";

import { AudioView } from "@/components/studio/audio-view";

export const metadata: Metadata = { title: "Audio overview · Elucen" };

export default async function Page({ params }: { params: Promise<{ overviewId: string }> }) {
  const { overviewId } = await params;
  return <AudioView overviewId={overviewId} />;
}
