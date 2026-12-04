"use client";

import { Check, Copy, Globe, Lock, RefreshCw, Share2, Users } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useRotateShareLink, useSetSharing, type PageDetail } from "@/hooks/use-pages";
import { cn } from "@/lib/utils";

type Visibility = PageDetail["visibility"];

const OPTIONS: { value: Visibility; label: string; description: string; icon: typeof Lock }[] = [
  { value: "private", label: "Only me", description: "Hidden from everyone else, including in chat answers", icon: Lock },
  { value: "workspace", label: "Workspace", description: "Every member of this workspace", icon: Users },
  { value: "public", label: "Anyone with the link", description: "Members, plus a read-only public page", icon: Globe },
];

export function shareUrl(token: string): string {
  return `${window.location.origin}/share/${token}`;
}

/** Who can see the page: only you, the workspace, or anyone with a link (read-only). */
export function ShareMenu({
  workspaceId,
  page,
  canEdit,
  isCreator,
}: {
  workspaceId: string;
  page: PageDetail;
  canEdit: boolean;
  isCreator: boolean;
}) {
  const setSharing = useSetSharing(workspaceId, page.id);
  const rotate = useRotateShareLink(workspaceId, page.id);
  const [copied, setCopied] = useState(false);
  const current = OPTIONS.find((o) => o.value === page.visibility) ?? OPTIONS[1]!;

  function choose(value: Visibility) {
    if (value === page.visibility) return;
    setSharing.mutate(value, {
      onSuccess: (s) => {
        if (s.visibility === "public" && s.share_token) {
          void navigator.clipboard.writeText(shareUrl(s.share_token)).catch(() => {});
          toast.success("Public link created and copied");
        } else toast.success(value === "private" ? "Only you can see this page now" : "Shared with the workspace");
      },
      onError: (error) => toast.error(error.message),
    });
  }

  async function copy() {
    if (!page.share_token) return;
    await navigator.clipboard.writeText(shareUrl(page.share_token));
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" className="h-8 gap-1.5" aria-label={`Sharing: ${current.label}`}>
          {page.visibility === "workspace" ? <Share2 className="size-4" /> : <current.icon className="size-4" />}
          <span className="hidden sm:inline">Share</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="border-b px-4 py-3">
          <p className="text-sm font-medium">Share this page</p>
          <p className="text-muted-foreground text-xs">Sub-pages follow a private page: they&apos;re hidden too.</p>
        </div>
        <div role="radiogroup" aria-label="Who can see this page" className="grid gap-0.5 p-1.5">
          {OPTIONS.map((o) => {
            const disabled = !canEdit || setSharing.isPending || (o.value === "private" && !isCreator);
            const selected = o.value === page.visibility;
            return (
              <button
                key={o.value}
                type="button"
                role="radio"
                aria-checked={selected}
                disabled={disabled}
                title={o.value === "private" && !isCreator ? "Only the person who created the page can make it private" : undefined}
                onClick={() => choose(o.value)}
                className={cn(
                  "hover:bg-muted flex items-start gap-3 rounded-md px-2.5 py-2 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50",
                  selected && "bg-muted",
                )}
              >
                <o.icon className="text-muted-foreground mt-0.5 size-4 shrink-0" />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm">{o.label}</span>
                  <span className="text-muted-foreground block text-xs">{o.description}</span>
                </span>
                {selected && <Check className="mt-0.5 size-4 shrink-0" />}
              </button>
            );
          })}
        </div>
        {page.visibility === "public" && page.share_token && (
          <div className="grid gap-2 border-t p-3">
            <div className="flex gap-1.5">
              <Input readOnly value={shareUrl(page.share_token)} className="h-8 text-xs" aria-label="Public link" onFocus={(e) => e.target.select()} />
              <Button size="sm" variant="outline" className="h-8 shrink-0" onClick={() => void copy()}>
                {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                {copied ? "Copied" : "Copy"}
              </Button>
            </div>
            {canEdit && (
              <button
                type="button"
                disabled={rotate.isPending}
                onClick={() =>
                  rotate.mutate(undefined, {
                    onSuccess: () => toast.success("New link created. The old one no longer works."),
                    onError: (error) => toast.error(error.message),
                  })
                }
                className="text-muted-foreground hover:text-foreground inline-flex w-fit items-center gap-1.5 text-xs"
              >
                <RefreshCw className="size-3" /> Replace the link (the old one stops working)
              </button>
            )}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
