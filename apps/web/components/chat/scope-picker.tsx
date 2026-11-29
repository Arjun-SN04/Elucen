"use client";

import { Check, Library, MessagesSquare } from "lucide-react";
import { useState } from "react";

import { SourceIcon } from "@/components/sources/source-icon";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Input } from "@/components/ui/input";
import { useReadySources } from "@/hooks/use-sources";

/** Choose which sources answers may use. `null` means all sources; `[]` means general chat (no sources). */
export function ScopePicker({
  workspaceId,
  value,
  onChange,
  disabled,
}: {
  workspaceId: string;
  value: string[] | null;
  onChange: (value: string[] | null) => void;
  disabled?: boolean;
}) {
  const sources = useReadySources(workspaceId);
  const [filter, setFilter] = useState("");
  const all = sources.data ?? [];
  const visible = all.filter((s) => s.title.toLowerCase().includes(filter.trim().toLowerCase()));
  const selected = new Set(value ?? []);
  const general = value !== null && value.length === 0;
  const label = general
    ? "General chat"
    : value === null
      ? "All sources"
      : value.length === 1
        ? (all.find((s) => s.id === value[0])?.title ?? "1 source")
        : `${value.length} sources`;

  function toggle(id: string) {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange(next.size ? [...next] : null);
  }

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" className="text-muted-foreground h-7 max-w-56 gap-1.5 px-2" disabled={disabled}>
          {general ? (
            <MessagesSquare className="size-3.5 shrink-0" aria-hidden />
          ) : (
            <Library className="size-3.5 shrink-0" aria-hidden />
          )}
          <span className="truncate">{label}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 p-0">
        <div className="border-b p-2">
          <Input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter sources…"
            className="h-8"
            aria-label="Filter sources"
          />
        </div>
        <div className="max-h-72 overflow-y-auto p-1" role="group" aria-label="Sources to use">
          <button
            type="button"
            onClick={() => onChange(null)}
            className="hover:bg-muted flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm"
          >
            <Check className={value === null ? "size-4" : "invisible size-4"} aria-hidden />
            All sources
          </button>
          <button
            type="button"
            onClick={() => onChange([])}
            className="hover:bg-muted flex w-full items-start gap-2 rounded-sm px-2 py-1.5 text-left text-sm"
          >
            <Check className={general ? "mt-0.5 size-4 shrink-0" : "invisible mt-0.5 size-4 shrink-0"} aria-hidden />
            <span>
              General chat
              <span className="text-muted-foreground block text-xs">No sources: the AI&apos;s own knowledge, plus the web</span>
            </span>
          </button>
          <div className="bg-border my-1 h-px" aria-hidden />
          {sources.isPending && <p className="text-muted-foreground px-2 py-1.5 text-sm">Loading…</p>}
          {!sources.isPending && all.length === 0 && (
            <p className="text-muted-foreground px-2 py-1.5 text-sm">No ready sources yet.</p>
          )}
          {visible.map((source) => (
            <label key={source.id} className="hover:bg-muted flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm">
              <Checkbox checked={selected.has(source.id)} onCheckedChange={() => toggle(source.id)} />
              <SourceIcon type={source.type} />
              <span className="truncate">{source.title}</span>
            </label>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
