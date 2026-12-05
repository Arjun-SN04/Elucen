import { Loader2, SearchX } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";

export function FullPageLoader({ label }: { label: string }) {
  return (
    <div className="text-muted-foreground flex min-h-svh items-center justify-center gap-2 text-sm" role="status">
      <Loader2 className="size-4 animate-spin" aria-hidden />
      {label}
    </div>
  );
}

export function FullPageError({
  title,
  description = "Something went wrong. Check your connection and try again.",
  onRetry,
  action,
}: {
  title: string;
  description?: string;
  onRetry?: () => void;
  action?: ReactNode;
}) {
  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-3 p-6 text-center">
      <h1 className="text-lg font-semibold">{title}</h1>
      <p className="text-muted-foreground max-w-sm text-sm">{description}</p>
      <div className="flex gap-2">
        {onRetry && (
          <Button variant="outline" onClick={onRetry}>
            Try again
          </Button>
        )}
        {action}
      </div>
    </div>
  );
}

/** "Not found" inside the workspace shell: a deleted or mistyped item, with a way back. */
export function NotFoundState({ title, description, href, back }: { title: string; description?: string; href: string; back: string }) {
  return (
    <div className="mx-auto grid max-w-md place-items-center gap-3 px-6 py-24 text-center">
      <SearchX className="text-muted-foreground size-8" aria-hidden />
      <div className="grid gap-1">
        <h1 className="font-medium">{title}</h1>
        <p className="text-muted-foreground text-sm">{description ?? "It may have been deleted, or the link is wrong."}</p>
      </div>
      <Button asChild variant="outline">
        <Link href={href}>{back}</Link>
      </Button>
    </div>
  );
}
