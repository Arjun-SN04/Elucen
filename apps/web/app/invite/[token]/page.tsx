import type { Metadata } from "next";

import { AcceptInvitation } from "@/components/workspace/accept-invitation";

export const metadata: Metadata = { title: "Join workspace" };

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <main className="bg-muted/40 flex min-h-svh items-center justify-center p-6">
      <div className="w-full max-w-sm">
        <AcceptInvitation token={token} />
      </div>
    </main>
  );
}
