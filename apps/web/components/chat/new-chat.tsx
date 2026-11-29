"use client";

import { ArrowUpRight, Library } from "lucide-react";
import { motion } from "motion/react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Composer } from "@/components/chat/composer";
import { ScopePicker } from "@/components/chat/scope-picker";
import { WebSearchToggle } from "@/components/chat/web-search-toggle";
import { SourceIcon } from "@/components/sources/source-icon";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { useCurrentWorkspace } from "@/components/workspace/workspace-context";
import { useCreateConversation } from "@/hooks/use-chat";
import { useReadySources, useSuggestedQuestions } from "@/hooks/use-sources";
import { useSession } from "@/lib/auth-client";
import { cn } from "@/lib/utils";
import { useChatModeStore } from "@/stores/chat-mode-store";
import { useChatStore } from "@/stores/chat-store";

const EASE = [0.22, 1, 0.36, 1] as const;
const MAX_SUGGESTIONS = 4;

function greeting(name: string | undefined): string {
  const hour = new Date().getHours();
  const part = hour < 5 ? "Good evening" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const first = name?.trim().split(/\s+/)[0];
  return first ? `${part}, ${first}` : part;
}

/** One switch: answer from the workspace's sources, or chat generally (off). */
function SourcesToggle({
  checked,
  onChange,
  disabled,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  disabled: boolean;
}) {
  return (
    <label
      className={cn(
        "bg-muted/50 inline-flex h-9 cursor-pointer items-center gap-2.5 rounded-full border py-1 pr-1.5 pl-3.5 text-[13px] font-medium transition-colors select-none",
        disabled && "cursor-not-allowed opacity-50",
      )}
      title={disabled ? "Add sources first" : undefined}
    >
      <Library className={cn("size-3.5", checked ? "text-foreground" : "text-muted-foreground")} strokeWidth={1.75} aria-hidden />
      <span className={checked ? "text-foreground" : "text-muted-foreground"}>Use your sources</span>
      <Switch checked={checked} onCheckedChange={onChange} disabled={disabled} aria-label="Use your sources" />
    </label>
  );
}

/** The new-chat screen: a greeting, the mode, a composer and suggested questions. */
export function NewChat() {
  const workspace = useCurrentWorkspace();
  const { data: session } = useSession();
  const router = useRouter();
  const params = useSearchParams();
  const sourceParam = params.get("source");
  // General chat by default; the last choice is remembered per workspace. "Ask about this"
  // links (?source=) always open a sources chat.
  const rememberSources = useChatModeStore((s) => s.useSources[workspace.id] ?? false);
  const setRememberSources = useChatModeStore((s) => s.setUseSources);
  const [scope, setScope] = useState<string[] | null>(sourceParam ? [sourceParam] : rememberSources ? null : []);
  const create = useCreateConversation(workspace.id);
  const setPending = useChatStore((s) => s.setPendingQuestion);
  const suggestions = useSuggestedQuestions(workspace.id);
  const ready = useReadySources(workspace.id);
  const noSources = ready.data?.length === 0;
  // With no sources yet, start in general chat rather than blocking.
  useEffect(() => {
    if (noSources && !sourceParam) setScope([]);
  }, [noSources, sourceParam]);
  const general = scope !== null && scope.length === 0;

  async function start(content: string) {
    try {
      const conversation = await create.mutateAsync({ source_ids: scope });
      setPending({ conversationId: conversation.id, content });
      router.push(`/w/${workspace.id}/chat/${conversation.id}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't start a conversation.");
    }
  }

  const questions = general
    ? []
    : (suggestions.data ?? []).filter((q) => !scope || scope.includes(q.source_id)).slice(0, MAX_SUGGESTIONS);
  const sourceTypes = new Map((ready.data ?? []).map((s) => [s.id, s.type]));

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center px-6 pt-10 pb-16">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6, ease: EASE }}
        className="text-center"
      >
        <h1 className="text-3xl font-semibold tracking-[-0.02em] sm:text-[2.1rem]">{greeting(session?.user.name)}</h1>
        <p className="text-muted-foreground mt-2 text-[15px]">
          {general
            ? "Ask anything. Elucen searches the web when it needs current facts."
            : "What would you like to know from your sources?"}
        </p>
      </motion.div>

      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6, delay: 0.08, ease: EASE }}
        className="mt-8 grid gap-3"
      >
        <div className="flex justify-center">
          <SourcesToggle
            checked={!general}
            disabled={noSources}
            onChange={(on) => {
              setScope(on ? null : []);
              setRememberSources(workspace.id, on);
            }}
          />
        </div>
        <Composer
          autoFocus
          size="lg"
          initialValue={params.get("q") ?? ""}
          busy={create.isPending}
          placeholder={general ? "Ask anything…" : "Ask a question about your sources…"}
          onSend={(text) => void start(text)}
          footer={
            <div className="flex items-center gap-1.5">
              {!general && <ScopePicker workspaceId={workspace.id} value={scope} onChange={setScope} />}
              <WebSearchToggle />
            </div>
          }
        />
      </motion.div>

      <div className="mt-8 min-h-40">
        {!general && suggestions.isPending ? (
          <div className="grid gap-1.5">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-11 rounded-xl" />
            ))}
          </div>
        ) : questions.length > 0 ? (
          <section aria-labelledby="suggested-heading">
            <h2 id="suggested-heading" className="text-muted-foreground mb-2 px-1 text-xs font-medium">
              Suggested from your sources
            </h2>
            <ul className="divide-y overflow-hidden rounded-2xl border">
              {questions.map((q, i) => (
                <motion.li
                  key={`${q.source_id}-${q.question}`}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.45, delay: 0.15 + i * 0.06, ease: EASE }}
                >
                  <button
                    type="button"
                    onClick={() => void start(q.question)}
                    disabled={create.isPending}
                    className="group hover:bg-muted/50 focus-visible:bg-muted/50 flex w-full items-center gap-3 px-4 py-3 text-left transition-colors focus-visible:outline-none"
                  >
                    <SourceIcon type={sourceTypes.get(q.source_id) ?? "txt"} className="text-muted-foreground size-4" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm">{q.question}</span>
                      <span className="text-muted-foreground block truncate text-xs">{q.source_title}</span>
                    </span>
                    <ArrowUpRight
                      className="text-muted-foreground size-4 shrink-0 opacity-0 transition-all group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:opacity-100"
                      aria-hidden
                    />
                  </button>
                </motion.li>
              ))}
            </ul>
          </section>
        ) : noSources ? (
          <p className="text-muted-foreground text-center text-sm">
            Want answers from your own documents?{" "}
            <Link href={`/w/${workspace.id}/sources`} className="text-foreground underline underline-offset-4">
              Add a source
            </Link>
          </p>
        ) : null}
      </div>
    </div>
  );
}
