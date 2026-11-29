"use client";

import { Root as SwitchPrimitive, Thumb as SwitchThumb, type SwitchProps } from "@animate-ui/react/primitives/radix-ui/switch";

import { cn } from "@/lib/utils";

/** An on/off switch (Animate UI primitive: the thumb springs between states). */
export function Switch({ className, ...props }: SwitchProps) {
  return (
    <SwitchPrimitive
      className={cn(
        "peer data-[state=checked]:bg-primary data-[state=unchecked]:bg-input focus-visible:ring-ring/50 dark:data-[state=unchecked]:bg-input/80 inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border border-transparent px-0.5 shadow-xs transition-colors outline-none focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:justify-end data-[state=unchecked]:justify-start",
        className,
      )}
      {...props}
    >
      <SwitchThumb className="bg-background dark:data-[state=unchecked]:bg-foreground dark:data-[state=checked]:bg-primary-foreground pointer-events-none block size-4 rounded-full shadow-sm ring-0" />
    </SwitchPrimitive>
  );
}
