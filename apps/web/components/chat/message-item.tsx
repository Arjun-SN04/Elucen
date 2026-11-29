"use client";

import type { Citation } from "@elucen/api-client";
import { CopyButton, CopyButtonIcon } from "@animate-ui/react/primitives/buttons/copy";
import { Slide } from "@animate-ui/react/primitives/effects/slide";
import { ShimmeringText } from "@animate-ui/react/primitives/texts/shimmering";
import { Check, Copy, CornerDownRight, RefreshCw, ThumbsDown, ThumbsUp } from "lucide-react";

import { LogoMark } from "@/components/brand/logo";
import { AnswerMarkdown } from "@/components/chat/answer-markdown";
import { citationLocation, openCitation } from "@/components/chat/citation-pill";
import { SourceIcon } from "@/components/sources/source-icon";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export function UserMessage({ content }: { content: string }) {
  return (
    <Slide direction="up" offset={10} className="flex justify-end" data-testid="user-message">
      <div className="from-primary to-primary/85 text-primary-foreground max-w-[85%] rounded-2xl rounded-br-sm bg-linear-to-br px-4 py-2.5 text-sm whitespace-pre-wrap shadow-sm">
        {content}
      </div>
    </Slide>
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
            className="hover:bg-muted focus-visible:ring-ring flex max-w-80 items-center gap-1.5 rounded-md border px-2 py-1 text-xs transition-colors focus-visible:ring-2 focus-visible:outline-none"
          >
            <span className="text-primary font-semibold tabular-nums">{c.marker}</span>
            <SourceIcon type={c.source_type} className="size-3.5" />
            <span className="max-w-40 shrink-0 truncate">{c.source_title}</span>
            {citationLocation(c) && (
              <span className="text-muted-foreground min-w-0 truncate" title={c.url ?? citationLocation(c)}>
                {citationLocation(c)}
              </span>
            )}
          </button>
        </li>
      ))}
    </ol>
  );
}

function Followups({ questions, onAsk }: { questions: string[]; onAsk: (question: string) => void }) {
  return (
    <div className="mt-3 grid gap-1.5" aria-label="Suggested follow-up questions">
      {questions.map((q, i) => (
        <Slide key={q} direction="up" offset={6} delay={i * 70}>
          <button
            type="button"
            onClick={() => onAsk(q)}
            className="text-muted-foreground hover:text-foreground hover:bg-muted focus-visible:ring-ring flex w-full items-center gap-2 rounded-md border border-dashed px-3 py-1.5 text-left text-sm transition-colors focus-visible:ring-2 focus-visible:outline-none"
          >
            <CornerDownRight className="size-3.5 shrink-0" aria-hidden />
            <span className="min-w-0 truncate">{q}</span>
          </button>
        </Slide>
      ))}
    </div>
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
  suggestions,
  onAsk,
}: {
  suggestions?: string[];
  /** Ask a suggested follow-up question. */
  onAsk?: (question: string) => void;
  content: string;
  citations: Citation[];
  streaming?: boolean;
  status?: string;
  feedback?: "up" | "down" | null;
  onFeedback?: (value: "up" | "down" | null) => void;
  onRegenerate?: () => void;
}) {
  return (
    <Slide
      direction="up"
      offset={10}
      className="group flex gap-3"
      data-testid="assistant-message"
      aria-busy={streaming ?? false}
    >
      <LogoMark className={cn("mt-0.5 size-7", streaming && "animate-pulse")} />
      <div className="grid min-w-0 flex-1 gap-1">
      {content ? (
        <AnswerMarkdown text={content} citations={citations} />
      ) : (
        <p className="pt-1 text-sm">
          <ShimmeringText text={status ?? "Thinking…"} duration={1.4} />
        </p>
      )}
      {!streaming && <CitedSources citations={citations} />}
      {!streaming && onAsk && suggestions && suggestions.length > 0 && (
        <Followups questions={suggestions} onAsk={onAsk} />
      )}
      {!streaming && (onFeedback || onRegenerate) && (
        <div className="mt-1 flex gap-0.5 opacity-70 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
          <Tooltip>
            <TooltipTrigger asChild>
              <CopyButton
                content={content}
                delay={1500}
                aria-label="Copy answer"
                className="text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-ring inline-grid size-7 place-items-center rounded-md focus-visible:ring-2 focus-visible:outline-none"
              >
                <CopyButtonIcon icon={<Copy className="size-3.5" />} copiedIcon={<Check className="size-3.5" />} />
              </CopyButton>
            </TooltipTrigger>
            <TooltipContent>Copy answer</TooltipContent>
          </Tooltip>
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
    </Slide>
  );
}
