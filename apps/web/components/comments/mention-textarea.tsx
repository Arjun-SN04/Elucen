"use client";

import { useRef, useState } from "react";

import { UserAvatar } from "@/components/layout/user-avatar";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

export interface Mentionable {
  id: string;
  name: string;
  email: string;
  image: string | null;
}

/** The member ids whose "@Name" is still in the text. */
export function mentionedIds(text: string, people: Mentionable[]): string[] {
  return people.filter((p) => text.includes(`@${p.name}`)).map((p) => p.id);
}

/** A textarea that suggests workspace members after "@". Enter sends, Shift+Enter adds a line. */
export function MentionTextarea({
  value,
  onChange,
  onSubmit,
  people,
  placeholder,
  autoFocus,
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  people: Mentionable[];
  placeholder?: string;
  autoFocus?: boolean;
  disabled?: boolean;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [query, setQuery] = useState<{ text: string; start: number } | null>(null);
  const [active, setActive] = useState(0);
  const matches = query
    ? people
        .filter((p) => `${p.name} ${p.email}`.toLowerCase().includes(query.text.toLowerCase()))
        .slice(0, 6)
    : [];

  function update(next: string, caret: number) {
    onChange(next);
    const m = /(^|\s)@([^\s@]{0,30})$/.exec(next.slice(0, caret));
    setQuery(m ? { text: m[2] ?? "", start: caret - (m[2]?.length ?? 0) - 1 } : null);
    setActive(0);
  }

  function pick(person: Mentionable) {
    if (!query || !ref.current) return;
    const caret = ref.current.selectionStart;
    const next = `${value.slice(0, query.start)}@${person.name} ${value.slice(caret)}`;
    onChange(next);
    setQuery(null);
    const pos = query.start + person.name.length + 2;
    requestAnimationFrame(() => {
      ref.current?.focus();
      ref.current?.setSelectionRange(pos, pos);
    });
  }

  return (
    <div className="relative">
      <Textarea
        ref={ref}
        value={value}
        autoFocus={autoFocus}
        disabled={disabled}
        placeholder={placeholder}
        rows={2}
        className="max-h-40 min-h-16 resize-none text-sm"
        onChange={(e) => update(e.target.value, e.target.selectionStart)}
        onKeyDown={(e) => {
          if (matches.length) {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => (a + (e.key === "ArrowDown" ? 1 : matches.length - 1)) % matches.length);
              return;
            }
            if (e.key === "Enter" || e.key === "Tab") {
              e.preventDefault();
              pick(matches[active]!);
              return;
            }
            if (e.key === "Escape") {
              setQuery(null);
              return;
            }
          }
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            if (value.trim()) onSubmit();
          }
        }}
      />
      {matches.length > 0 && (
        <ul role="listbox" className="bg-popover absolute inset-x-0 top-full z-50 mt-1 overflow-hidden rounded-md border p-1 shadow-md">
          {matches.map((p, i) => (
            <li key={p.id}>
              <button
                type="button"
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(p);
                }}
                className={cn("flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm", i === active && "bg-muted")}
              >
                <UserAvatar name={p.name} email={p.email} image={p.image} className="size-5 rounded-full text-[9px]" />
                <span className="truncate">{p.name}</span>
                <span className="text-muted-foreground ml-auto truncate text-xs">{p.email}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
