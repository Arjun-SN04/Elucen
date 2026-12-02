import { FileText } from "lucide-react";

import { cn } from "@/lib/utils";

/** A page's icon: the emoji the user chose, or a plain page icon. */
export function PageIcon({ icon, className }: { icon?: string | null; className?: string }) {
  if (icon) return <span className={cn("inline-block w-4 shrink-0 text-center text-[13px] leading-none", className)}>{icon}</span>;
  return <FileText className={cn("text-muted-foreground size-4 shrink-0", className)} strokeWidth={1.75} aria-hidden />;
}
