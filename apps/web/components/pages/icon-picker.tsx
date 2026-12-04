"use client";

import { Search } from "lucide-react";
import { useState } from "react";

import { Input } from "@/components/ui/input";
import { PAGE_ICONS, pageIconName } from "@/lib/page-icons";
import { cn } from "@/lib/utils";

const ENTRIES = Object.entries(PAGE_ICONS);

/** A searchable grid of line icons for pages. */
export function IconPicker({
  value,
  onPick,
  onRemove,
}: {
  value?: string | null;
  onPick: (name: string) => void;
  onRemove?: () => void;
}) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const shown = ENTRIES.filter(([name, { label }]) => !q || name.includes(q) || label.toLowerCase().includes(q));
  const current = pageIconName(value);
  return (
    <div className="grid w-72 gap-2">
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2" />
          <Input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search icons"
            className="h-8 pl-8"
            onKeyDown={(e) => {
              if (e.key === "Enter" && shown[0]) onPick(shown[0][0]);
            }}
          />
        </div>
        {onRemove && (
          <button type="button" onClick={onRemove} className="text-muted-foreground hover:text-foreground shrink-0 text-xs">
            Remove
          </button>
        )}
      </div>
      {shown.length === 0 ? (
        <p className="text-muted-foreground py-6 text-center text-xs">No icons match “{query}”.</p>
      ) : (
        <div className="grid max-h-60 grid-cols-8 gap-0.5 overflow-y-auto">
          {shown.map(([name, { icon: Icon, label }]) => (
            <button
              key={name}
              type="button"
              onClick={() => onPick(name)}
              title={label.split(" ")[0]}
              aria-label={`Use ${label.split(" ")[0]} icon`}
              aria-pressed={current === name}
              className={cn(
                "text-muted-foreground hover:bg-muted hover:text-foreground grid size-8 place-items-center rounded-md transition-colors",
                current === name && "bg-muted text-foreground",
              )}
            >
              <Icon className="size-[18px]" strokeWidth={1.75} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
