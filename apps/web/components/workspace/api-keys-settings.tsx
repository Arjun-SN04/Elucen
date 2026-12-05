"use client";

import { Check, Copy, KeyRound } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useCurrentWorkspace } from "@/components/workspace/workspace-context";
import { useApiKeys, useCreateApiKey, useRevokeApiKey, type ApiKey } from "@/hooks/use-api-keys";
import { atLeast } from "@/lib/roles";

const when = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString(undefined, { dateStyle: "medium" }) : "never";

/** Admins create and revoke keys for the public API. A new key is shown once. */
export function ApiKeysSettings() {
  const workspace = useCurrentWorkspace();
  const isAdmin = atLeast(workspace.role, "admin");
  const keys = useApiKeys(workspace.id, isAdmin);
  const create = useCreateApiKey(workspace.id);
  const revoke = useRevokeApiKey(workspace.id);
  const [name, setName] = useState("");
  const [shown, setShown] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirm, setConfirm] = useState<ApiKey | null>(null);

  if (!isAdmin) return null;
  const active = (keys.data ?? []).filter((k) => !k.revoked_at);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">API keys</CardTitle>
        <CardDescription>
          Add sources and ask questions from other tools with the public API. A key acts as you, with your role in
          this workspace.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            create.mutate(name.trim(), {
              onSuccess: (k) => {
                setShown(k.key);
                setCopied(false);
                setName("");
              },
              onError: (err) => toast.error(err.message),
            });
          }}
        >
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Key name, e.g. Zapier"
            maxLength={100}
            aria-label="New key name"
          />
          <Button type="submit" disabled={!name.trim() || create.isPending}>
            <KeyRound className="size-4" /> Create key
          </Button>
        </form>
        {active.length === 0 ? (
          <p className="text-muted-foreground text-sm">No keys yet.</p>
        ) : (
          <ul className="divide-y rounded-md border" aria-label="API keys">
            {active.map((k) => (
              <li key={k.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                <div className="min-w-0">
                  <div className="truncate font-medium">{k.name}</div>
                  <div className="text-muted-foreground text-xs">
                    <code>{k.prefix}_…</code> · created {when(k.created_at)} · last used {when(k.last_used_at)}
                  </div>
                </div>
                <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setConfirm(k)}>
                  Revoke
                </Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>

      <Dialog open={shown !== null} onOpenChange={(open) => !open && setShown(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Copy your new key</DialogTitle>
            <DialogDescription>It won&apos;t be shown again. Store it somewhere safe.</DialogDescription>
          </DialogHeader>
          <div className="flex gap-2">
            <Input readOnly value={shown ?? ""} className="font-mono text-xs" aria-label="New API key" />
            <Button
              variant="outline"
              size="icon"
              aria-label="Copy key"
              onClick={async () => {
                await navigator.clipboard.writeText(shown ?? "");
                setCopied(true);
              }}
            >
              {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
            </Button>
          </div>
          <p className="text-muted-foreground text-xs">
            Send it as <code>Authorization: Bearer &lt;key&gt;</code> to <code>/v1/api/…</code>.
          </p>
          <DialogFooter>
            <Button onClick={() => setShown(null)}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={confirm !== null} onOpenChange={(open) => !open && setConfirm(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Revoke “{confirm?.name}”?</DialogTitle>
            <DialogDescription>Anything using this key stops working right away.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirm(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={revoke.isPending}
              onClick={() =>
                confirm &&
                revoke.mutate(confirm.id, {
                  onSuccess: () => setConfirm(null),
                  onError: (err) => toast.error(err.message),
                })
              }
            >
              Revoke key
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
