"use client";

import { MailPlus, MoreHorizontal, UserPlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { UserAvatar } from "@/components/layout/user-avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { InviteMemberForm } from "@/components/workspace/invite-member-form";
import { useCurrentWorkspace } from "@/components/workspace/workspace-context";
import {
  useCreateInvitation,
  useInvitations,
  useMe,
  useMembers,
  useRemoveMember,
  useRevokeInvitation,
  useUpdateMember,
} from "@/hooks/use-workspaces";
import { ApiError, type Schemas } from "@/lib/api";
import { assignableRoles, atLeast, canManageMember, ROLE_LABELS, type Role } from "@/lib/roles";
import { useWorkspaceStore } from "@/stores/workspace-store";

function message(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback;
}

export function MembersSettings({ openInvite }: { openInvite: boolean }) {
  const workspace = useCurrentWorkspace();
  const isAdmin = atLeast(workspace.role, "admin");
  const [inviteOpen, setInviteOpen] = useState(openInvite && isAdmin);
  const createInvitation = useCreateInvitation(workspace.id);

  return (
    <div className="mx-auto grid max-w-4xl gap-6 p-6 md:p-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Members</h1>
          <p className="text-muted-foreground mt-1 text-sm">People with access to {workspace.name}.</p>
        </div>
        {isAdmin && (
          <Button onClick={() => setInviteOpen(true)}>
            <UserPlus className="size-4" aria-hidden /> Invite people
          </Button>
        )}
      </div>

      <MembersTable />
      {isAdmin && <PendingInvitations />}

      <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Invite to {workspace.name}</DialogTitle>
            <DialogDescription>We&apos;ll email them a link to join. Links expire after 7 days.</DialogDescription>
          </DialogHeader>
          <InviteMemberForm
            actorRole={workspace.role}
            onCancel={() => setInviteOpen(false)}
            onSubmit={async (values) => {
              try {
                await createInvitation.mutateAsync(values);
              } catch (error) {
                throw new Error(message(error, "Couldn't send the invite."));
              }
              toast.success(`Invitation sent to ${values.email}`);
              setInviteOpen(false);
            }}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}

function MembersTable() {
  const workspace = useCurrentWorkspace();
  const me = useMe();
  const members = useMembers(workspace.id);
  const rows = members.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <Card>
      <CardContent className="p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">Member</TableHead>
              <TableHead className="w-40">Role</TableHead>
              <TableHead className="w-12">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {members.isPending
              ? Array.from({ length: 3 }, (_, i) => (
                  <TableRow key={i}>
                    <TableCell className="pl-4">
                      <Skeleton className="h-8 w-48" />
                    </TableCell>
                    <TableCell>
                      <Skeleton className="h-7 w-24" />
                    </TableCell>
                    <TableCell />
                  </TableRow>
                ))
              : rows.map((m) => <MemberRow key={m.user_id} member={m} isSelf={m.user_id === me.data?.user.id} />)}
          </TableBody>
        </Table>
        {members.hasNextPage && (
          <div className="border-t p-3 text-center">
            <Button variant="ghost" size="sm" onClick={() => void members.fetchNextPage()} disabled={members.isFetchingNextPage}>
              {members.isFetchingNextPage ? "Loading…" : "Load more"}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function MemberRow({ member, isSelf }: { member: Schemas["MemberOut"]; isSelf: boolean }) {
  const workspace = useCurrentWorkspace();
  const router = useRouter();
  const setLast = useWorkspaceStore((s) => s.setLastWorkspaceId);
  const update = useUpdateMember(workspace.id);
  const remove = useRemoveMember(workspace.id);
  const canManage = !isSelf && canManageMember(workspace.role, member.role);
  const canChangeRole = canManage || (isSelf && workspace.role === "owner");
  const options = assignableRoles(workspace.role);

  async function changeRole(role: Role) {
    try {
      await update.mutateAsync({ userId: member.user_id, role });
      toast.success(`${member.name ?? member.email} is now ${ROLE_LABELS[role].toLowerCase()}`);
    } catch (error) {
      toast.error(message(error, "Couldn't change the role."));
    }
  }

  async function removeMember() {
    try {
      await remove.mutateAsync(member.user_id);
      if (isSelf) {
        setLast(null);
        router.replace("/app");
      } else {
        toast.success(`Removed ${member.name ?? member.email}`);
      }
    } catch (error) {
      toast.error(message(error, "Couldn't remove this member."));
    }
  }

  return (
    <TableRow>
      <TableCell className="pl-4">
        <div className="flex items-center gap-3">
          <UserAvatar name={member.name} email={member.email} image={member.image} />
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">
              {member.name ?? member.email}
              {isSelf && <span className="text-muted-foreground font-normal"> (you)</span>}
            </p>
            <p className="text-muted-foreground truncate text-xs">{member.email}</p>
          </div>
        </div>
      </TableCell>
      <TableCell>
        {canChangeRole ? (
          <Select value={member.role} onValueChange={(v) => void changeRole(v as Role)} disabled={update.isPending}>
            <SelectTrigger size="sm" className="w-32" aria-label={`Role for ${member.email}`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {options.map((r) => (
                <SelectItem key={r} value={r}>
                  {ROLE_LABELS[r]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <Badge variant="secondary">{ROLE_LABELS[member.role]}</Badge>
        )}
      </TableCell>
      <TableCell>
        {(canManage || isSelf) && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${member.email}`}>
                <MoreHorizontal className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem variant="destructive" onSelect={() => void removeMember()}>
                {isSelf ? "Leave workspace" : "Remove from workspace"}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </TableCell>
    </TableRow>
  );
}

function PendingInvitations() {
  const workspace = useCurrentWorkspace();
  const invitations = useInvitations(workspace.id, true);
  const revoke = useRevokeInvitation(workspace.id);

  if (invitations.isPending || !invitations.data?.length) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <MailPlus className="size-4" aria-hidden /> Pending invitations
        </CardTitle>
        <CardDescription>Invitations that haven&apos;t been accepted yet.</CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="divide-y">
          {invitations.data.map((inv) => (
            <li key={inv.id} className="flex items-center justify-between gap-3 py-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{inv.email}</p>
                <p className="text-muted-foreground text-xs">
                  {ROLE_LABELS[inv.role]} · expires {new Date(inv.expires_at).toLocaleDateString()}
                </p>
              </div>
              <Button
                variant="ghost"
                size="sm"
                disabled={revoke.isPending}
                onClick={() =>
                  revoke.mutate(inv.id, {
                    onSuccess: () => toast.success(`Revoked invitation for ${inv.email}`),
                    onError: (e) => toast.error(message(e, "Couldn't revoke the invitation.")),
                  })
                }
              >
                Revoke
              </Button>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
