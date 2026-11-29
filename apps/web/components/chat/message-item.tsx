"use client";

import type { Citation } from "@elucen/api-client";
import { Check, Copy, Loader2, RefreshCw, ThumbsDown, ThumbsUp } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { AnswerMarkdown } from "@/components/chat/answer-markdown";
import { openCitation } from "@/components/chat/citation-pill";
import { SourceIcon } from "@/components/sources/source-icon";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { asLocator, locationLabel } from "@/lib/locator";
import { cn } from "@/lib/utils";

export function UserMessage({ content }: { content: string }) {
  return (
    <div className="flex justify-end" data-testid="user-message">
      <div className="bg-muted max-w-[85%] rounded-2xl rounded-br-sm px-4 py-2.5 text-sm whitespace-pre-wrap">
        {content}
      </div>
    </div>
  );
}

function CitedSources({ citations }: { citations: Citation[] }) {
  if (!citations.length) return null;
  return (
    <ol className="mt-3 flex flex-wrap gap-1.5" aria-label="Sources cited">
      {citations.map((c) => (
        <li key={c.marker}>
          <button
            type="button"
            onClick={() => openCitation(c)}
            className="hover:bg-muted focus-visible:ring-ring flex max-w-64 items-center gap-1.5 rounded-md border px-2 py-1 text-xs transition-colors focus-visible:ring-2 focus-visible:outline-none"
          >
            <span className="text-primary font-semibold tabular-nums">{c.marker}</span>
            <SourceIcon type={c.source_type} className="size-3.5" />
            <span className="truncate">{c.source_title}</span>
            {locationLabel(asLocator(c.locator)) && (
              <span className="text-muted-foreground shrink-0">{locationLabel(asLocator(c.locator))}</span>
            )}
          </button>
        </li>
      ))}
    </ol>
  );
}

function IconAction({
  label,
  onClick,
  active,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className={cn("text-muted-foreground size-7", active && "text-foreground bg-muted")}
          onClick={onClick}
          disabled={disabled}
          aria-label={label}
          aria-pressed={active}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

export function AssistantMessage({
  content,
  citations,
  streaming,
  status,
  feedback,
  onFeedback,
  onRegenerate,
}: {
  content: string;
  citations: Citation[];
  streaming?: boolean;
  status?: string;
  feedback?: "up" | "down" | null;
  onFeedback?: (value: "up" | "down" | null) => void;
  onRegenerate?: () => void;
}) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Couldn't copy to the clipboard.");
    }
  }

  return (
    <div className="group grid gap-1" data-testid="assistant-message" aria-busy={streaming ?? false}>
      {content ? (
        <AnswerMarkdown text={content} citations={citations} />
      ) : (
        <p className="text-muted-foreground flex items-center gap-2 text-sm">
          <Loader2 className="size-4 animate-spin" aria-hidden /> {status ?? "Thinking…"}
        </p>
      )}
      {!streaming && <CitedSources citations={citations} />}
      {!streaming && (onFeedback || onRegenerate) && (
        <div className="mt-1 flex gap-0.5 opacity-70 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
          <IconAction label={copied ? "Copied" : "Copy answer"} onClick={() => void copy()}>
            {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
          </IconAction>
          {onFeedback && (
            <>
              <IconAction label="Good answer" active={feedback === "up"} onClick={() => onFeedback(feedback === "up" ? null : "up")}>
                <ThumbsUp className="size-3.5" />
              </IconAction>
              <IconAction
                label="Bad answer"
                active={feedback === "down"}
                onClick={() => onFeedback(feedback === "down" ? null : "down")}
              >
                <ThumbsDown className="size-3.5" />
              </IconAction>
            </>
          )}
          {onRegenerate && (
            <IconAction label="Regenerate answer" onClick={onRegenerate}>
              <RefreshCw className="size-3.5" />
            </IconAction>
          )}
        </div>
      )}
    </div>
  );
}
