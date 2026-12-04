import { pageIcon, pageIconName } from "@/lib/page-icons";
import { cn } from "@/lib/utils";

/** A page's line icon: the one the user chose (older emoji map to the closest icon), or a plain page icon. */
export function PageIcon({ icon, className }: { icon?: string | null; className?: string }) {
  const Icon = pageIcon(icon);
  const chosen = pageIconName(icon) !== null;
  return (
    <Icon
      className={cn("size-4 shrink-0", chosen ? "text-foreground/80" : "text-muted-foreground", className)}
      strokeWidth={1.75}
      aria-hidden
    />
  );
}
