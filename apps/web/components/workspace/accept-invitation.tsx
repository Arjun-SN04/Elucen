"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { WorkspaceIcon } from "@/components/layout/workspace-switcher";
import { useAcceptInvitation, useInvitationPreview } from "@/hooks/use-workspaces";
import { ApiError } from "@/lib/api";
import { clearApiToken } from "@/lib/api";
import { signOut, useSession } from "@/lib/auth-client";
import { ROLE_LABELS } from "@/lib/roles";

export function AcceptInvitation({ token }: { token: string }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: session } = useSession();
  const preview = useInvitationPreview(token);
  const accept = useAcceptInvitation(token);
  const invitePath = `/invite/${encodeURIComponent(token)}`;

  async function switchAccount() {
    await signOut();
    clearApiToken();
    queryClient.clear();
    const email = preview.data?.email ?? "";
    router.replace(`/sign-in?next=${encodeURIComponent(invitePath)}${email ? `&email=${encodeURIComponent(email)}` : ""}`);
  }

  async function onAccept() {
    try {
      const ws = await accept.mutateAsync();
      toast.success(`Welcome to ${ws.name}`);
      router.replace(`/w/${ws.id}`);
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Couldn't accept the invitation.");
    }
  }

  if (preview.isPending) {
    return (
      <Card>
        <CardContent className="text-muted-foreground flex items-center justify-center gap-2 py-10 text-sm">
          <Loader2 className="size-4 animate-spin" aria-hidden /> Loading invitation…
        </CardContent>
      </Card>
    );
  }

  if (preview.error || !preview.data) {
    return (
      <Card>
        <CardHeader>
          <CardTitle role="heading" aria-level={1}>Invitation not found</CardTitle>
          <CardDescription>
            This link is invalid or was revoked. Ask the person who invited you for a new one.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button className="w-full" onClick={() => router.replace("/app")}>
            Go to Elucen
          </Button>
        </CardContent>
      </Card>
    );
  }

  const inv = preview.data;
  const ws = { name: inv.workspace_name, icon: inv.workspace_icon };

  return (
    <Card>
      <CardHeader className="items-center text-center">
        <WorkspaceIcon workspace={ws} className="mx-auto mb-2 size-12 text-lg" />
        <CardTitle role="heading" aria-level={1} className="text-xl">Join {inv.workspace_name}</CardTitle>
        <CardDescription>
          You&apos;ve been invited as <strong>{ROLE_LABELS[inv.role].toLowerCase()}</strong>.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        {inv.status === "accepted" && !inv.email_matches && (
          <p className="text-muted-foreground text-center text-sm">This invitation has already been used.</p>
        )}
        {inv.status === "expired" && (
          <p className="text-muted-foreground text-center text-sm">
            This invitation has expired. Ask for a new one.
          </p>
        )}
        {inv.status !== "expired" && !inv.email_matches && (
          <>
            <p className="text-muted-foreground text-center text-sm">
              This invitation was sent to <span className="text-foreground font-medium">{inv.email}</span>, but
              you&apos;re signed in as <span className="text-foreground font-medium">{session?.user.email}</span>.
            </p>
            <Button variant="outline" onClick={() => void switchAccount()}>
              Switch account
            </Button>
          </>
        )}
        {inv.email_matches && inv.status !== "expired" && (
          <Button onClick={() => void onAccept()} disabled={accept.isPending}>
            {accept.isPending ? "Joining…" : inv.status === "accepted" ? "Open workspace" : "Accept invitation"}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
