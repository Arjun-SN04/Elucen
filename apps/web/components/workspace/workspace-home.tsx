"use client";

import { Fade, Fades } from "@animate-ui/react/primitives/effects/fade";
import { ArrowRight, Library, MessageSquare, Sparkles, UserPlus, Users } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { UserAvatar } from "@/components/layout/user-avatar";
import { PageIcon } from "@/components/pages/page-icon";
import { SourceIcon } from "@/components/sources/source-icon";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useCurrentWorkspace } from "@/components/workspace/workspace-context";
import { useReadySources } from "@/hooks/use-sources";
import { useMembers } from "@/hooks/use-workspaces";
import { atLeast, ROLE_LABELS } from "@/lib/roles";
import { useRecentsStore, type RecentItem } from "@/stores/recents-store";

const NO_RECENTS: RecentItem[] = [];

/** Pages, sources and chats opened recently in this browser. */
function RecentlyOpened({ workspaceId }: { workspaceId: string }) {
  const recents = useRecentsStore((s) => s.byWorkspace[workspaceId]) ?? NO_RECENTS;
  // Recents live in localStorage: render them only after hydration to match the server HTML.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted || recents.length === 0) return null;
  const base = `/w/${workspaceId}`;
  return (
    <section aria-labelledby="recent-heading" className="grid gap-2">
      <h2 id="recent-heading" className="text-muted-foreground text-xs font-medium">
        Jump back in
      </h2>
      <ul className="grid gap-1 sm:grid-cols-2">
        {recents.slice(0, 6).map((r) => (
          <li key={`${r.type}-${r.id}`} className="min-w-0">
            <Link
              href={r.type === "page" ? `${base}/pages/${r.id}` : r.type === "source" ? `${base}/sources/${r.id}` : `${base}/chat/${r.id}`}
              className="hover:bg-muted focus-visible:ring-ring flex min-w-0 items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors focus-visible:ring-2 focus-visible:outline-none"
            >
              <span className="text-muted-foreground flex size-4 shrink-0 items-center justify-center">
                {r.type === "page" ? (
                  <PageIcon icon={r.icon} className="text-base" />
                ) : r.type === "source" ? (
                  <SourceIcon type={r.icon ?? "txt"} />
                ) : (
                  <MessageSquare className="size-4" aria-hidden />
                )}
              </span>
              <span className="truncate">{r.title || "Untitled"}</span>
              <span className="text-muted-foreground ml-auto shrink-0 text-xs capitalize">{r.type}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function WorkspaceHome() {
  const workspace = useCurrentWorkspace();
  const members = useMembers(workspace.id);
  const list = members.data?.pages.flatMap((p) => p.items) ?? [];
  const canInvite = atLeast(workspace.role, "admin");
  const roleLabel = ROLE_LABELS[workspace.role].toLowerCase();
  const ready = useReadySources(workspace.id);
  const sourceCount = ready.data?.length ?? 0;
  const canAdd = atLeast(workspace.role, "editor");

  return (
    <div className="mx-auto grid max-w-3xl gap-6 p-6 md:p-10">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{workspace.name}</h1>
        <p className="text-muted-foreground mt-1 text-sm">
          You&apos;re {/^[aeiou]/i.test(roleLabel) ? "an" : "a"} {roleLabel} in this workspace.
        </p>
        {workspace.description && (
          <p className="mt-4 max-w-2xl text-[15px] leading-relaxed whitespace-pre-line">{workspace.description}</p>
        )}
      </div>

      {(workspace.starter_questions ?? []).length > 0 && sourceCount > 0 && (
        <section aria-labelledby="starters-heading" className="grid gap-2">
          <h2 id="starters-heading" className="text-muted-foreground text-xs font-medium">
            Try asking
          </h2>
          <div className="flex flex-wrap gap-2">
            {(workspace.starter_questions ?? []).map((q) => (
              <Link
                key={q}
                href={`/w/${workspace.id}/chat?q=${encodeURIComponent(q)}`}
                className="hover:bg-muted focus-visible:ring-ring inline-flex max-w-full items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors focus-visible:ring-2 focus-visible:outline-none"
              >
                <Sparkles className="text-muted-foreground size-3.5 shrink-0" aria-hidden />
                <span className="truncate">{q}</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <Fades holdDelay={90}>
        <Link
          href={`/w/${workspace.id}/chat`}
          className="group hover:border-primary/30 hover:shadow-primary/5 focus-visible:ring-ring block h-full rounded-xl border p-5 transition-all hover:-translate-y-0.5 hover:shadow-lg focus-visible:ring-2 focus-visible:outline-none"
        >
          <MessageSquare className="text-primary mb-3 size-5" aria-hidden />
          <p className="flex items-center gap-1 font-medium">
            Ask a question <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
          </p>
          <p className="text-muted-foreground mt-1 text-sm">
            {sourceCount
              ? "Get answers from your sources, with citations to the exact page or moment."
              : "Once you've added sources, ask anything about them."}
          </p>
        </Link>
        <Link
          href={`/w/${workspace.id}/sources`}
          className="group hover:border-primary/30 hover:shadow-primary/5 focus-visible:ring-ring block h-full rounded-xl border p-5 transition-all hover:-translate-y-0.5 hover:shadow-lg focus-visible:ring-2 focus-visible:outline-none"
        >
          <Library className="text-primary mb-3 size-5" aria-hidden />
          <p className="flex items-center gap-1 font-medium">
            {sourceCount ? `${sourceCount} source${sourceCount === 1 ? "" : "s"}` : canAdd ? "Add sources" : "Sources"}
            <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
          </p>
          <p className="text-muted-foreground mt-1 text-sm">
            {canAdd ? "Upload PDFs and documents, or add web pages and YouTube videos." : "Browse what this workspace knows."}
          </p>
        </Link>
        </Fades>
      </div>

      <RecentlyOpened workspaceId={workspace.id} />

      <Fade delay={200}>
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
      </Fade>
    </div>
  );
}
