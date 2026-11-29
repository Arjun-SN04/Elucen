"use client";

import { SlidingNumber } from "@animate-ui/react/primitives/texts/sliding-number";
import { FileText, HardDrive, Layers, MessageSquare, Plus, Sparkles, Users, X, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useCurrentWorkspace } from "@/components/workspace/workspace-context";
import { useMembers, useTransferOwnership, useUpdateWorkspace, useWorkspaceUsage } from "@/hooks/use-workspaces";
import { ApiError, type Schemas } from "@/lib/api";
import { formatBytes } from "@/lib/locator";
import { cn } from "@/lib/utils";

type AnswerSettings = Schemas["AnswerSettings"];

const DEFAULT_ANSWER_SETTINGS: AnswerSettings = { length: "balanced", language: "auto", allow_web_search: true };
const MAX_STARTERS = 5;
const LANGUAGES = [
  "English",
  "Hindi",
  "Malayalam",
  "Tamil",
  "Telugu",
  "Kannada",
  "Bengali",
  "Marathi",
  "Spanish",
  "French",
  "German",
  "Portuguese",
  "Arabic",
  "Japanese",
  "Chinese",
];

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback;
}

// ---------------------------------------------------------------------------- about

/** Description and starter questions, shown to members on the workspace home. */
export function AboutSettings({ disabled }: { disabled: boolean }) {
  const workspace = useCurrentWorkspace();
  const update = useUpdateWorkspace(workspace.id);
  const [description, setDescription] = useState(workspace.description ?? "");
  const [starters, setStarters] = useState<string[]>(workspace.starter_questions ?? []);
  const [draft, setDraft] = useState("");

  const saved = JSON.stringify([workspace.description ?? "", workspace.starter_questions ?? []]);
  const dirty = JSON.stringify([description.trim(), starters]) !== saved;

  function addStarter() {
    const q = draft.trim();
    if (!q || starters.length >= MAX_STARTERS || starters.includes(q)) return;
    setStarters([...starters, q]);
    setDraft("");
  }

  async function save() {
    try {
      await update.mutateAsync({ description: description.trim(), starter_questions: starters });
      toast.success("Saved");
    } catch (error) {
      toast.error(errorMessage(error, "Couldn't save changes."));
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">About this workspace</CardTitle>
        <CardDescription>Shown on the workspace home, so members know what it&apos;s for.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-6">
        <Field>
          <FieldLabel htmlFor="ws-description">Description</FieldLabel>
          <Textarea
            id="ws-description"
            value={description}
            maxLength={500}
            rows={3}
            disabled={disabled}
            placeholder="What's in here, and what is it for?"
            onChange={(e) => setDescription(e.target.value)}
          />
          <FieldDescription className="text-right tabular-nums">{description.length}/500</FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor="ws-starter">Starter questions</FieldLabel>
          <FieldDescription>Up to {MAX_STARTERS} questions members can ask with one click.</FieldDescription>
          {starters.length > 0 && (
            <ul className="grid gap-1.5">
              {starters.map((q, i) => (
                <li key={q} className="bg-muted/40 flex items-center gap-2 rounded-md border px-3 py-2 text-sm">
                  <Sparkles className="text-muted-foreground size-3.5 shrink-0" aria-hidden />
                  <span className="min-w-0 flex-1 truncate">{q}</span>
                  {!disabled && (
                    <button
                      type="button"
                      onClick={() => setStarters(starters.filter((_, j) => j !== i))}
                      className="text-muted-foreground hover:text-foreground rounded p-0.5"
                      aria-label={`Remove "${q}"`}
                    >
                      <X className="size-3.5" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {!disabled && starters.length < MAX_STARTERS && (
            <div className="flex gap-2">
              <Input
                id="ws-starter"
                value={draft}
                maxLength={200}
                placeholder="e.g. What were the main findings last quarter?"
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addStarter();
                  }
                }}
              />
              <Button type="button" variant="outline" onClick={addStarter} disabled={!draft.trim()}>
                <Plus className="size-4" aria-hidden /> Add
              </Button>
            </div>
          )}
        </Field>
      </CardContent>
      {!disabled && (
        <CardFooter className="mt-6 justify-end">
          <Button onClick={() => void save()} disabled={!dirty || update.isPending}>
            {update.isPending ? "Saving…" : "Save changes"}
          </Button>
        </CardFooter>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------------------- answers

const LENGTHS: { value: AnswerSettings["length"]; label: string; hint: string }[] = [
  { value: "brief", label: "Brief", hint: "A few sentences" },
  { value: "balanced", label: "Balanced", hint: "The default" },
  { value: "detailed", label: "Detailed", hint: "Thorough, with context" },
];

/** How answers are written for everyone in the workspace. Saves as soon as something changes. */
export function AnswerPreferences({ disabled }: { disabled: boolean }) {
  const workspace = useCurrentWorkspace();
  const update = useUpdateWorkspace(workspace.id);
  const current = { ...DEFAULT_ANSWER_SETTINGS, ...workspace.answer_settings };

  function change(patch: Partial<AnswerSettings>) {
    update.mutate(
      { answer_settings: { ...current, ...patch } },
      {
        onSuccess: () => toast.success("Answer preferences updated"),
        onError: (error) => toast.error(errorMessage(error, "Couldn't save changes.")),
      },
    );
  }

  const busy = disabled || update.isPending;
  const languages = current.language === "auto" || LANGUAGES.includes(current.language) ? LANGUAGES : [current.language, ...LANGUAGES];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Answer preferences</CardTitle>
        <CardDescription>Defaults for every answer in this workspace.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-6">
        <Field>
          <FieldLabel id="answer-length-label">Answer length</FieldLabel>
          <div role="radiogroup" aria-labelledby="answer-length-label" className="grid grid-cols-3 gap-2">
            {LENGTHS.map((option) => {
              const selected = current.length === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={busy}
                  onClick={() => !selected && change({ length: option.value })}
                  className={cn(
                    "focus-visible:ring-ring rounded-lg border p-3 text-left text-sm transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed",
                    selected ? "border-foreground/40 bg-muted" : "hover:bg-muted/50",
                  )}
                >
                  <span className="block font-medium">{option.label}</span>
                  <span className="text-muted-foreground block text-xs">{option.hint}</span>
                </button>
              );
            })}
          </div>
        </Field>
        <Field>
          <FieldLabel htmlFor="answer-language">Answer language</FieldLabel>
          <Select value={current.language} onValueChange={(language) => change({ language })} disabled={busy}>
            <SelectTrigger id="answer-language" className="w-full sm:w-64">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="auto">Same as the question</SelectItem>
              {languages.map((language) => (
                <SelectItem key={language} value={language}>
                  {language}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FieldDescription>Answers are written in this language, whatever language the sources use.</FieldDescription>
        </Field>
        <div className="flex items-start justify-between gap-6">
          <div className="grid gap-1">
            <label htmlFor="allow-web" className="text-sm font-medium">
              Allow web search
            </label>
            <p className="text-muted-foreground text-sm">
              {workspace.web_search_available
                ? "Members can switch on web search in chat. Web pages are cited next to your sources."
                : "Web search isn't set up on this server yet (add a Groq or Tavily key)."}
            </p>
          </div>
          <Switch
            id="allow-web"
            checked={current.allow_web_search}
            disabled={busy || !workspace.web_search_available}
            onCheckedChange={(allow_web_search) => change({ allow_web_search })}
          />
        </div>
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------- usage

function Stat({ icon: Icon, label, value, hint }: { icon: LucideIcon; label: string; value: number | string; hint?: string }) {
  return (
    <div className="rounded-lg border p-4">
      <div className="text-muted-foreground flex items-center gap-1.5 text-xs">
        <Icon className="size-3.5" strokeWidth={1.75} aria-hidden />
        {label}
      </div>
      <div className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums">
        {typeof value === "number" ? <SlidingNumber number={value} thousandSeparator="," /> : value}
      </div>
      {hint && <p className="text-muted-foreground mt-0.5 text-xs">{hint}</p>}
    </div>
  );
}

export function UsageOverview() {
  const workspace = useCurrentWorkspace();
  const usage = useWorkspaceUsage(workspace.id);
  const u = usage.data;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Usage</CardTitle>
        <CardDescription>What this workspace holds, and this month&apos;s activity.</CardDescription>
      </CardHeader>
      <CardContent>
        {usage.isPending ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-[88px]" />
            ))}
          </div>
        ) : usage.error || !u ? (
          <p className="text-muted-foreground text-sm">Couldn&apos;t load usage right now.</p>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Stat
              icon={FileText}
              label="Sources"
              value={u.sources}
              hint={u.sources === u.sources_ready ? "All ready" : `${u.sources_ready} ready`}
            />
            <Stat icon={Layers} label="Passages indexed" value={u.passages} />
            <Stat icon={HardDrive} label="Storage" value={formatBytes(u.storage_bytes) || "0 B"} />
            <Stat icon={MessageSquare} label="Answers this month" value={u.answers_this_month} />
            <Stat
              icon={Sparkles}
              label="AI tokens this month"
              value={u.tokens_this_month}
              hint={`${u.conversations} conversation${u.conversations === 1 ? "" : "s"} in total`}
            />
            <Stat icon={Users} label="Members" value={u.members} />
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------- ownership

/** A Danger-zone row: hand the workspace to another member. Only shown to owners. */
export function TransferOwnership() {
  const workspace = useCurrentWorkspace();
  const members = useMembers(workspace.id);
  const transfer = useTransferOwnership(workspace.id);
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState("");
  const candidates = (members.data?.pages.flatMap((p) => p.items) ?? []).filter((m) => m.user_id !== workspace.owner_id);
  const chosen = candidates.find((m) => m.user_id === target);

  async function run() {
    try {
      await transfer.mutateAsync(target);
      toast.success(`${chosen?.name || chosen?.email} now owns ${workspace.name}. You're an admin.`);
      setOpen(false);
    } catch (error) {
      toast.error(errorMessage(error, "Couldn't transfer ownership."));
    }
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="text-sm">
        <p className="font-medium">Transfer ownership</p>
        <p className="text-muted-foreground">Make another member the owner. You&apos;ll become an admin.</p>
      </div>
      <Button variant="outline" onClick={() => setOpen(true)} disabled={candidates.length === 0} title={candidates.length === 0 ? "Invite someone first" : undefined}>
        Transfer
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setTarget("");
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Transfer ownership?</DialogTitle>
            <DialogDescription>
              The new owner gets full control of &quot;{workspace.name}&quot;, including deleting it. You&apos;ll stay on as an
              admin.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="new-owner">New owner</FieldLabel>
            <Select value={target} onValueChange={setTarget}>
              <SelectTrigger id="new-owner" className="w-full">
                <SelectValue placeholder="Choose a member" />
              </SelectTrigger>
              <SelectContent>
                {candidates.map((m) => (
                  <SelectItem key={m.user_id} value={m.user_id}>
                    {m.name ? `${m.name} (${m.email})` : m.email}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button variant="destructive" disabled={!target || transfer.isPending} onClick={() => void run()}>
              {transfer.isPending ? "Transferring…" : "Transfer ownership"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
