"use client";

import { ReactRenderer, type Editor } from "@tiptap/react";
import type { SuggestionKeyDownProps, SuggestionOptions, SuggestionProps } from "@tiptap/suggestion";
import type { LucideIcon } from "lucide-react";
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";

import { cn } from "@/lib/utils";

export interface SuggestionItem {
  id: string;
  title: string;
  description?: string;
  icon?: LucideIcon;
  /** An emoji or short text shown instead of an icon (page icons). */
  emoji?: string | null;
  group?: string;
}

export interface SuggestionListHandle {
  onKeyDown: (props: SuggestionKeyDownProps) => boolean;
}

interface ListProps {
  items: SuggestionItem[];
  command: (item: SuggestionItem) => void;
  empty: string;
}

/** The floating list used by the "/" menu and @mentions, with keyboard navigation. */
export const SuggestionList = forwardRef<SuggestionListHandle, ListProps>(function SuggestionList(
  { items, command, empty },
  ref,
) {
  const [selected, setSelected] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => setSelected(0), [items]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${selected}"]`)?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  useImperativeHandle(ref, () => ({
    onKeyDown: ({ event }) => {
      if (!items.length) return false;
      if (event.key === "ArrowDown") {
        setSelected((i) => (i + 1) % items.length);
        return true;
      }
      if (event.key === "ArrowUp") {
        setSelected((i) => (i - 1 + items.length) % items.length);
        return true;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        const item = items[selected];
        if (item) command(item);
        return true;
      }
      return false;
    },
  }));

  let lastGroup: string | undefined;
  return (
    <div
      ref={listRef}
      role="listbox"
      className="bg-popover text-popover-foreground z-50 max-h-80 w-72 overflow-y-auto rounded-xl border p-1 shadow-lg"
    >
      {items.length === 0 ? (
        <p className="text-muted-foreground px-3 py-2 text-sm">{empty}</p>
      ) : (
        items.map((item, i) => {
          const header = item.group && item.group !== lastGroup ? item.group : null;
          lastGroup = item.group;
          const Icon = item.icon;
          return (
            <div key={item.id}>
              {header && <p className="text-muted-foreground px-2.5 pt-2 pb-1 text-[11px] font-medium">{header}</p>}
              <button
                type="button"
                role="option"
                aria-selected={i === selected}
                data-index={i}
                onMouseEnter={() => setSelected(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => command(item)}
                className={cn(
                  "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-sm",
                  i === selected && "bg-muted",
                )}
              >
                <span className="bg-background grid size-8 shrink-0 place-items-center rounded-md border text-base">
                  {item.emoji ? item.emoji : Icon ? <Icon className="size-4" strokeWidth={1.75} /> : null}
                </span>
                <span className="min-w-0">
                  <span className="block truncate font-medium">{item.title}</span>
                  {item.description && (
                    <span className="text-muted-foreground block truncate text-xs">{item.description}</span>
                  )}
                </span>
              </button>
            </div>
          );
        })
      )}
    </div>
  );
});

/** Suggestion `render()` that shows `SuggestionList`, positioned by the suggestion plugin. */
export function suggestionRenderer(empty: string): SuggestionOptions<SuggestionItem>["render"] {
  return () => {
    let renderer: ReactRenderer<SuggestionListHandle, ListProps> | null = null;
    let unmount: (() => void) | null = null;
    const props = (p: SuggestionProps<SuggestionItem>): ListProps => ({ items: p.items, command: p.command, empty });
    return {
      onStart: (p) => {
        renderer = new ReactRenderer(SuggestionList, { props: props(p), editor: p.editor as Editor });
        unmount = p.mount(renderer.element as HTMLElement);
      },
      onUpdate: (p) => renderer?.updateProps(props(p)),
      onKeyDown: (p) => {
        if (p.event.key === "Escape") {
          unmount?.();
          return true;
        }
        return renderer?.ref?.onKeyDown(p) ?? false;
      },
      onExit: () => {
        unmount?.();
        renderer?.destroy();
        renderer = null;
        unmount = null;
      },
    };
  };
}
