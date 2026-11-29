"use client";

import { Globe } from "lucide-react";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useCurrentWorkspace } from "@/components/workspace/workspace-context";
import { cn } from "@/lib/utils";
import { useWebSearchStore } from "@/stores/web-search-store";

/** Whether web search can be used here, and whether the member switched it on. */
export function useWebSearch() {
  const workspace = useCurrentWorkspace();
  const available = workspace.web_search_available && (workspace.answer_settings?.allow_web_search ?? true);
  const enabled = useWebSearchStore((s) => s.enabled[workspace.id] ?? false);
  const setEnabled = useWebSearchStore((s) => s.setEnabled);
  return {
    available,
    enabled: available && enabled,
    setEnabled: (value: boolean) => setEnabled(workspace.id, value),
  };
}

/** A pill in the composer that turns web search on or off for the next questions. */
export function WebSearchToggle({ disabled }: { disabled?: boolean }) {
  const { available, enabled, setEnabled } = useWebSearch();
  if (!available) return null;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-pressed={enabled}
          disabled={disabled}
          onClick={() => setEnabled(!enabled)}
          className={cn(
            "focus-visible:ring-ring inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:opacity-50",
            enabled
              ? "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300"
              : "text-muted-foreground hover:bg-muted hover:text-foreground",
          )}
        >
          <Globe className="size-3.5" aria-hidden />
          Web
        </button>
      </TooltipTrigger>
      <TooltipContent>{enabled ? "Web search is on: answers can also cite web pages" : "Also search the web"}</TooltipContent>
    </Tooltip>
  );
}
