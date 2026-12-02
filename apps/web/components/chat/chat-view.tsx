"use client";

import { AlertCircle, Download, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef } from "react";
import { toast } from "sonner";

import { Composer } from "@/components/chat/composer";
import { AssistantMessage, UserMessage } from "@/components/chat/message-item";
import { ScopePicker } from "@/components/chat/scope-picker";
import { useWebSearch, WebSearchToggle } from "@/components/chat/web-search-toggle";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useCurrentWorkspace } from "@/components/workspace/workspace-context";
import {
  pendingStatusText,
  useAnswerStream,
  useConversation,
  useMessageFeedback,
  useUpdateConversation,
} from "@/hooks/use-chat";
import { conversationMarkdown, downloadText, safeFilename } from "@/lib/export-conversation";
import { ApiError } from "@/lib/api";
import { useChatStore } from "@/stores/chat-store";
import { useRecentsStore } from "@/stores/recents-store";

export function ChatView({ conversationId }: { conversationId: string }) {
  const workspace = useCurrentWorkspace();
  const conversation = useConversation(workspace.id, conversationId);
  const update = useUpdateConversation(workspace.id, conversationId);
  const feedback = useMessageFeedback(workspace.id, conversationId);
  const { pending, busy, send, regenerate, stop, dismissError } = useAnswerStream(workspace.id, conversationId);
  const peekPending = useChatStore((s) => s.peekPendingQuestion);
  const clearPending = useChatStore((s) => s.clearPendingQuestion);
  const web = useWebSearch();

  // A question typed on the new-chat screen is sent when this page opens, and forgotten once
  // its answer is under way.
  useEffect(() => {
    const question = peekPending(conversationId);
    if (question) void send(question, web.enabled);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once per conversation
  }, [conversationId]);
  useEffect(() => {
    if (pending && pending.status !== "searching") clearPending(conversationId);
  }, [pending, conversationId, clearPending]);

  const visit = useRecentsStore((s) => s.visit);
  const convTitle = conversation.data?.title;
  useEffect(() => {
    if (convTitle) visit(workspace.id, { type: "chat", id: conversationId, title: convTitle });
  }, [convTitle, conversationId, visit, workspace.id]);
  const loaded = conversation.data?.messages;
  const messages = useMemo(() => loaded ?? [], [loaded]);
  // While regenerating, hide the answer being replaced.
  const regenerating = pending !== null && pending.question === null && messages.at(-1)?.role === "assistant";
  const visible = useMemo(() => (regenerating ? messages.slice(0, -1) : messages), [messages, regenerating]);
  // While a new question streams, the refetched conversation may already contain it.
  const showPendingQuestion =
    pending?.question != null && !(visible.at(-1)?.role === "user" && visible.at(-1)?.content === pending.question);

  // Follow the answer as it streams, but only while the reader is at the bottom: scrolling up
  // to read stops the auto-scroll until they come back down (or send a new question).
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  useEffect(() => {
    if (pending?.status === "searching") stick.current = true;
  }, [pending?.status]);
  useEffect(() => {
    const el = scroller.current;
    if (!el || !stick.current) return;
    const frame = requestAnimationFrame(() => {
      el.scrollTop = el.scrollHeight;
    });
    return () => cancelAnimationFrame(frame);
  }, [messages.length, pending?.text, pending?.status]);

  // Saved messages only re-render when the conversation changes, not on every streamed word.
  const lastAssistantId = useMemo(() => [...visible].reverse().find((m) => m.role === "assistant")?.id, [visible]);
  const latest = useRef({ feedback, regenerate, send, webEnabled: web.enabled });
  latest.current = { feedback, regenerate, send, webEnabled: web.enabled };
  const hasPending = pending !== null;
  const saved = useMemo(
    () =>
      visible.map((m) =>
        m.role === "user" ? (
          <UserMessage key={m.id} content={m.content} />
        ) : (
          <AssistantMessage
            key={m.id}
            content={m.content}
            citations={m.citations}
            feedback={m.feedback}
            onFeedback={(value) =>
              latest.current.feedback.mutate(
                { messageId: m.id, feedback: value },
                { onError: (error) => toast.error(error.message) },
              )
            }
            onRegenerate={
              !busy && m.id === lastAssistantId ? () => void latest.current.regenerate(latest.current.webEnabled) : undefined
            }
            suggestions={m.id === lastAssistantId && !hasPending ? m.suggestions : undefined}
            onAsk={busy ? undefined : (q) => void latest.current.send(q, latest.current.webEnabled)}
          />
        ),
      ),
    [visible, busy, lastAssistantId, hasPending],
  );

  if (conversation.isPending) {
    return (
      <div className="mx-auto grid w-full max-w-3xl gap-4 p-6">
        <Skeleton className="ml-auto h-10 w-1/2" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  }
  if (conversation.error) {
    const notFound = conversation.error instanceof ApiError && conversation.error.status === 404;
    return (
      <div className="grid flex-1 place-items-center p-6 text-center">
        <div className="grid gap-3">
          <p className="font-medium">{notFound ? "Conversation not found" : "Couldn't load this conversation"}</p>
          <Button asChild variant="outline">
            <Link href={`/w/${workspace.id}/chat`}>Start a new chat</Link>
          </Button>
        </div>
      </div>
    );
  }

  const data = conversation.data;
  const isGeneral = data.source_ids !== null && data.source_ids.length === 0;

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {visible.length > 0 && (
        <Button
          variant="ghost"
          size="sm"
          className="text-muted-foreground absolute top-2 right-3 z-10 h-7 gap-1.5 text-xs"
          disabled={busy}
          onClick={() => downloadText(safeFilename(data.title), conversationMarkdown(data.title, visible))}
          title="Download this conversation as a Markdown file"
        >
          <Download className="size-3.5" aria-hidden /> Export
        </Button>
      )}
      <div
        ref={scroller}
        className="min-h-0 flex-1 overflow-y-auto"
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
      >
        <div className="mx-auto grid w-full max-w-3xl gap-6 px-4 pt-12 pb-6 md:px-6 md:pt-8" aria-live="polite">
          {visible.length === 0 && !pending && (
            <p className="text-muted-foreground py-12 text-center text-sm">Ask a question to get started.</p>
          )}
          {saved}
          {pending && (
            <>
              {showPendingQuestion && <UserMessage content={pending.question!} />}
              {pending.status === "error" ? (
                <div role="alert" className="border-destructive/40 bg-destructive/5 flex items-start gap-3 rounded-lg border p-3 text-sm">
                  <AlertCircle className="text-destructive mt-0.5 size-4 shrink-0" aria-hidden />
                  <div className="grid flex-1 gap-2">
                    <p>{pending.error}</p>
                    <div className="flex gap-2">
                      <Button size="sm" variant="outline" onClick={() => void regenerate(pending.webSearch)}>
                        <RefreshCw className="size-3.5" aria-hidden /> Try again
                      </Button>
                      <Button size="sm" variant="ghost" onClick={dismissError}>
                        Dismiss
                      </Button>
                    </div>
                  </div>
                </div>
              ) : (
                <AssistantMessage
                  content={pending.text}
                  citations={pending.citations ?? pending.candidates}
                  streaming={pending.status !== "done"}
                  status={pendingStatusText(pending, isGeneral)}
                  suggestions={pending.status === "done" ? pending.suggestions : undefined}
                  onAsk={pending.status === "done" ? (q) => void send(q, web.enabled) : undefined}
                />
              )}
            </>
          )}
        </div>
      </div>
      <div className="mx-auto w-full max-w-3xl px-4 pb-4 md:px-6">
        <Composer
          busy={busy}
          placeholder={isGeneral ? "Ask anything…" : "Ask a question about your sources…"}
          onSend={(text) => void send(text, web.enabled)}
          onStop={stop}
          footer={
            <div className="flex items-center gap-1.5">
              <ScopePicker
                workspaceId={workspace.id}
                value={data.source_ids ?? null}
                disabled={busy || update.isPending}
                onChange={(value) => update.mutate({ source_ids: value }, { onError: (error) => toast.error(error.message) })}
              />
              <WebSearchToggle disabled={busy} />
            </div>
          }
        />
        <p className="text-muted-foreground mt-2 text-center text-xs">
          {isGeneral
            ? "General chat: answers use the AI's own knowledge, and the web for current facts. Check anything important."
            : web.enabled
              ? "Answers come from your sources and the web. Check the citations for anything important."
              : "Answers come from your sources. Check the citations for anything important."}
        </p>
      </div>
    </div>
  );
}
