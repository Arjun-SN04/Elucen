"use client";

import { Check } from "lucide-react";

import { WORKSPACE_ICONS } from "@/lib/workspace-icons";
import { cn } from "@/lib/utils";

/** A grid of workspace icons. An empty value means "use the first letter of the name". */
export function IconPicker({
  value,
  onChange,
  initial,
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  initial: string;
  disabled?: boolean;
}) {
  const options = [["", null] as const, ...Object.entries(WORKSPACE_ICONS)];
  return (
    <div role="radiogroup" aria-label="Workspace icon" className="flex flex-wrap gap-1.5">
      {options.map(([name, entry]) => {
        const selected = value === name || (!name && !(value in WORKSPACE_ICONS));
        const Icon = entry?.icon;
        return (
          <button
            key={name || "initial"}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={entry?.label ?? "First letter of the name"}
            title={entry?.label ?? "First letter of the name"}
            disabled={disabled}
            onClick={() => onChange(name)}
            className={cn(
              "focus-visible:ring-ring relative grid size-9 place-items-center rounded-lg border transition-all focus-visible:ring-2 focus-visible:outline-none disabled:opacity-50",
              selected
                ? "border-primary bg-primary text-primary-foreground shadow-sm"
                : "hover:bg-muted text-muted-foreground hover:text-foreground hover:-translate-y-px",
            )}
          >
            {Icon ? <Icon className="size-4" aria-hidden /> : <span className="text-sm font-semibold">{initial}</span>}
            {selected && (
              <Check className="bg-background text-primary absolute -top-1 -right-1 size-3.5 rounded-full p-0.5 shadow" aria-hidden />
            )}
          </button>
        );
      })}
    </div>
  );
}
