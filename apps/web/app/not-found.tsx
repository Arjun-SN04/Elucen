import Link from "next/link";

import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";

export const metadata = { title: "Page not found · Elucen" };

export default function NotFound() {
  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-6 p-6 text-center">
      <Logo />
      <div className="grid gap-2">
        <p className="text-muted-foreground font-mono text-sm">404</p>
        <h1 className="text-2xl font-semibold tracking-tight">This page doesn&apos;t exist</h1>
        <p className="text-muted-foreground max-w-sm text-sm">The link may be broken, or the page may have moved.</p>
      </div>
      <Button asChild>
        <Link href="/app">Go to Elucen</Link>
      </Button>
    </main>
  );
}
