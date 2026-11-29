"use client";

import { UserPlus, Users } from "lucide-react";
import Link from "next/link";

import { UserAvatar } from "@/components/layout/user-avatar";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useCurrentWorkspace } from "@/components/workspace/workspace-context";
import { useMembers } from "@/hooks/use-workspaces";
import { atLeast, ROLE_LABELS } from "@/lib/roles";

export function WorkspaceHome() {
  const workspace = useCurrentWorkspace();
  const members = useMembers(workspace.id);
  const list = members.data?.pages.flatMap((p) => p.items) ?? [];
  const canInvite = atLeast(workspace.role, "admin");
  const roleLabel = ROLE_LABELS[workspace.role].toLowerCase();

  return (
    <div className="mx-auto grid max-w-3xl gap-6 p-6 md:p-10">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{workspace.name}</h1>
        <p className="text-muted-foreground mt-1 text-sm">
          You&apos;re {/^[aeiou]/i.test(roleLabel) ? "an" : "a"} {roleLabel} in this workspace.
        </p>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-4">
          <div className="grid gap-1">
            <CardTitle className="flex items-center gap-2 text-base">
              <Users className="size-4" aria-hidden /> Members
            </CardTitle>
            <CardDescription>
              {list.length <= 1
                ? "It's just you so far. Invite teammates to share knowledge and collaborate."
                : `${list.length}${members.hasNextPage ? "+" : ""} people have access to this workspace.`}
            </CardDescription>
          </div>
          {canInvite && (
            <Button asChild size="sm">
              <Link href={`/w/${workspace.id}/settings/members?invite=1`}>
                <UserPlus className="size-4" aria-hidden /> Invite
              </Link>
            </Button>
          )}
        </CardHeader>
        <CardContent>
          {members.isPending ? (
            <div className="flex gap-2">
              <Skeleton className="size-8 rounded-lg" />
              <Skeleton className="size-8 rounded-lg" />
            </div>
          ) : (
            <ul className="flex flex-wrap gap-2" aria-label="Workspace members">
              {list.slice(0, 12).map((m) => (
                <li key={m.user_id} title={m.name ?? m.email}>
                  <UserAvatar name={m.name} email={m.email} image={m.image} />
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
