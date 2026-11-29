import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

/** Title block shared by the auth pages. */
export function AuthHeading({ icon: Icon, title, children }: { icon?: LucideIcon; title: string; children?: ReactNode }) {
  return (
    <div className="mb-8 grid gap-2">
      {Icon && (
        <span className="bg-primary/10 text-primary ring-primary/15 mb-2 grid size-11 place-items-center rounded-xl ring-1">
          <Icon className="size-5" aria-hidden />
        </span>
      )}
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      {children && <p className="text-muted-foreground text-sm leading-relaxed">{children}</p>}
    </div>
  );
}
