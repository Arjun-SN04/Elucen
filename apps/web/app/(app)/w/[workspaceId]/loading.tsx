import { Skeleton } from "@/components/ui/skeleton";

/** Shown inside the app shell while a workspace page loads, so the sidebar never blanks. */
export default function WorkspacePageLoading() {
  return (
    <div className="mx-auto w-full max-w-4xl px-6 py-8" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-7 w-48" />
      <Skeleton className="mt-3 h-4 w-80" />
      <div className="mt-8 grid gap-3">
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-16 w-3/4" />
      </div>
    </div>
  );
}
