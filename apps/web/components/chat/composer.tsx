"use client";

import { ArrowUp, Square } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";

const MAX_CHARS = 4000;

/** Question input. Enter sends, Shift+Enter adds a line. */
export function Composer({
  onSend,
  onStop,
  busy,
  disabled,
  placeholder = "Ask a question about your sources…",
  initialValue = "",
  autoFocus,
  footer,
}: {
  onSend: (text: string) => void;
  onStop?: () => void;
  busy?: boolean;
  disabled?: boolean;
  placeholder?: string;
  initialValue?: string;
  autoFocus?: boolean;
  footer?: ReactNode;
}) {
  const [value, setValue] = useState(initialValue);
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => setValue(initialValue), [initialValue]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, [value]);

  function submit() {
    const text = value.trim();
    if (!text || busy || disabled) return;
    onSend(text);
    setValue("");
  }

  return (
    <form
      className="bg-background focus-within:ring-ring/40 rounded-2xl border shadow-sm focus-within:ring-2"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <label htmlFor="question" className="sr-only">
        Question
      </label>
      <textarea
        id="question"
        ref={ref}
        rows={1}
        value={value}
        autoFocus={autoFocus}
        maxLength={MAX_CHARS}
        placeholder={placeholder}
        disabled={disabled}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            submit();
          }
        }}
        className="placeholder:text-muted-foreground block max-h-60 w-full resize-none bg-transparent px-4 pt-3 pb-1 text-sm outline-none"
      />
      <div className="flex items-center justify-between gap-2 px-2 pb-2">
        <div className="min-w-0">{footer}</div>
        {busy ? (
          <Button type="button" size="icon" variant="secondary" className="size-8 rounded-full" onClick={onStop} aria-label="Stop">
            <Square className="size-3.5 fill-current" />
          </Button>
        ) : (
          <Button type="submit" size="icon" className="size-8 rounded-full" disabled={!value.trim() || disabled} aria-label="Send">
            <ArrowUp className="size-4" />
          </Button>
        )}
      </div>
    </form>
  );
}
