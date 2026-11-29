"use client";

import { Sparkles, UploadCloud } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { Composer } from "@/components/chat/composer";
import { ScopePicker } from "@/components/chat/scope-picker";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useCurrentWorkspace } from "@/components/workspace/workspace-context";
import { useCreateConversation } from "@/hooks/use-chat";
import { useReadySources, useSuggestedQuestions } from "@/hooks/use-sources";
import { useChatStore } from "@/stores/chat-store";

/** The new-chat screen: suggested questions and a composer. Sending creates the conversation. */
export function NewChat() {
  const workspace = useCurrentWorkspace();
  const router = useRouter();
  const params = useSearchParams();
  const sourceParam = params.get("source");
  const [scope, setScope] = useState<string[] | null>(sourceParam ? [sourceParam] : null);
  const create = useCreateConversation(workspace.id);
  const setPending = useChatStore((s) => s.setPendingQuestion);
  const suggestions = useSuggestedQuestions(workspace.id);
  const ready = useReadySources(workspace.id);
  const noSources = ready.data?.length === 0;

  async function start(content: string) {
    try {
      const conversation = await create.mutateAsync({ source_ids: scope });
      setPending({ conversationId: conversation.id, content });
      router.push(`/w/${workspace.id}/chat/${conversation.id}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't start a conversation.");
    }
  }

  const questions = (suggestions.data ?? []).filter((q) => !scope || scope.includes(q.source_id));

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-8 p-6">
      <div className="text-center">
        <Sparkles className="text-primary mx-auto mb-3 size-8" aria-hidden />
        <h1 className="text-2xl font-semibold tracking-tight">Ask your sources</h1>
        <p className="text-muted-foreground mt-2 text-sm">
          Answers come only from your workspace&apos;s sources, with citations you can check.
        </p>
      </div>

      {noSources ? (
        <div className="grid place-items-center gap-3 rounded-xl border border-dashed p-8 text-center">
          <UploadCloud className="text-muted-foreground size-8" aria-hidden />
          <p className="text-sm">Add a document, web page or video first.</p>
          <Button asChild>
            <Link href={`/w/${workspace.id}/sources`}>Go to Sources</Link>
          </Button>
        </div>
      ) : (
        <>
          <Composer
            autoFocus
            initialValue={params.get("q") ?? ""}
            busy={create.isPending}
            onSend={(text) => void start(text)}
            footer={<ScopePicker workspaceId={workspace.id} value={scope} onChange={setScope} />}
          />
          {suggestions.isPending ? (
            <div className="grid gap-2 sm:grid-cols-2">
              <Skeleton className="h-14" />
              <Skeleton className="h-14" />
            </div>
          ) : (
            questions.length > 0 && (
              <section aria-labelledby="suggested-heading" className="grid gap-2">
                <h2 id="suggested-heading" className="text-muted-foreground text-xs font-medium">
                  Suggested questions
                </h2>
                <div className="grid gap-2 sm:grid-cols-2">
                  {questions.map((q) => (
                    <button
                      key={`${q.source_id}-${q.question}`}
                      type="button"
                      onClick={() => void start(q.question)}
                      disabled={create.isPending}
                      className="hover:bg-muted/60 focus-visible:ring-ring rounded-lg border p-3 text-left text-sm transition-colors focus-visible:ring-2 focus-visible:outline-none"
                    >
                      <span className="line-clamp-2">{q.question}</span>
                      <span className="text-muted-foreground mt-1 block truncate text-xs">{q.source_title}</span>
                    </button>
                  ))}
                </div>
              </section>
            )
          )}
        </>
      )}
    </div>
  );
}
