"use client";

import { UserAvatar } from "@/components/layout/user-avatar";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { Collaborator } from "@/hooks/use-collab";

/** Who else has the page open, as overlapping avatars ringed in their cursor colour. */
export function Presence({ others }: { others: Collaborator[] }) {
  if (others.length === 0) return null;
  const shown = others.slice(0, 4);
  const extra = others.length - shown.length;
  return (
    <div className="flex items-center -space-x-1.5" aria-label={`${others.length} other ${others.length === 1 ? "person" : "people"} here`}>
      {shown.map((p) => (
        <Tooltip key={p.id}>
          <TooltipTrigger asChild>
            <span className="rounded-full p-[2px]" style={{ background: p.color }}>
              <UserAvatar name={p.name} image={p.image} className="ring-background size-6 rounded-full text-[10px] ring-2" />
            </span>
          </TooltipTrigger>
          <TooltipContent>{p.name} is here</TooltipContent>
        </Tooltip>
      ))}
      {extra > 0 && (
        <span className="bg-muted ring-background grid size-7 place-items-center rounded-full text-[10px] font-medium ring-2">
          +{extra}
        </span>
      )}
    </div>
  );
}
