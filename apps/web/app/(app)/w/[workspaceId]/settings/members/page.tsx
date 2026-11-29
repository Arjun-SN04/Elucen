import type { Metadata } from "next";

import { MembersSettings } from "@/components/workspace/members-settings";

export const metadata: Metadata = { title: "Members" };

export default async function MembersPage({ searchParams }: { searchParams: Promise<{ invite?: string }> }) {
  const { invite } = await searchParams;
  return <MembersSettings openInvite={invite === "1"} />;
}
