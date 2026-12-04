import Link from "next/link";

import { Button } from "@/components/ui/button";

export default function SharedPageNotFound() {
  return (
    <main className="grid min-h-dvh place-items-center p-6">
      <div className="grid max-w-sm gap-3 text-center">
        <h1 className="text-xl font-semibold">This link doesn&apos;t work</h1>
        <p className="text-muted-foreground text-sm">
          The page may no longer be shared, or the link was replaced. Ask the person who sent it for a new one.
        </p>
        <Button asChild variant="outline" className="mx-auto mt-2">
          <Link href="/">Go to Elucen</Link>
        </Button>
      </div>
    </main>
  );
}
