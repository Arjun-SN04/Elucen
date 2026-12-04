import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";

import { Logo } from "@/components/brand/logo";
import { PageIcon } from "@/components/pages/page-icon";
import { PublicDoc, type DocNode } from "@/components/share/public-doc";
import { COVER_GRADIENTS } from "@/lib/cover-gradients";
import { pageIconName } from "@/lib/page-icons";

interface PublicPage {
  title: string;
  icon: string | null;
  cover: string | null;
  cover_url: string | null;
  doc: DocNode;
  updated_at: string;
  workspace_name: string;
}

// The server reaches the API on its internal address when it has one (inside Docker).
const API = process.env.API_INTERNAL_URL || process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

const load = cache(async (token: string): Promise<PublicPage | "missing" | "busy"> => {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return "missing";
  const resp = await fetch(`${API}/v1/public/pages/${token}`, { cache: "no-store" });
  if (resp.status === 404) return "missing";
  if (resp.status === 429) return "busy";
  if (!resp.ok) throw new Error(`The page couldn't be loaded (${resp.status}).`);
  return (await resp.json()) as PublicPage;
});

export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const page = await load((await params).token);
  const title = typeof page === "object" ? `${page.title || "Untitled"} · ${page.workspace_name}` : "Shared page";
  // Shared links are unlisted: keep them out of search engines.
  return { title, robots: { index: false, follow: false }, referrer: "no-referrer" };
}

const updated = new Intl.DateTimeFormat("en", { dateStyle: "medium" });

export default async function SharedPage({ params }: { params: Promise<{ token: string }> }) {
  const page = await load((await params).token);
  if (page === "missing") notFound();
  if (page === "busy") {
    return (
      <main className="grid min-h-dvh place-items-center p-6 text-center">
        <p className="text-muted-foreground text-sm">Too many requests. Wait a moment and reload the page.</p>
      </main>
    );
  }
  const gradient = page.cover?.startsWith("gradient:") ? COVER_GRADIENTS[page.cover.slice("gradient:".length)] : null;
  const background = page.cover_url ? `center / cover no-repeat url("${page.cover_url}")` : gradient;

  return (
    <div className="min-h-dvh">
      <header className="bg-background/80 sticky top-0 z-10 border-b backdrop-blur">
        <div className="mx-auto flex h-12 max-w-5xl items-center justify-between gap-4 px-4">
          <span className="text-muted-foreground truncate text-sm">
            Shared from <span className="text-foreground font-medium">{page.workspace_name}</span>
          </span>
          <span className="text-muted-foreground flex items-center gap-2 text-xs">
            Made with <Logo />
          </span>
        </div>
      </header>
      {background && <div className="h-48 w-full md:h-56" style={{ background }} aria-hidden />}
      <article className="mx-auto w-full max-w-3xl px-6 pb-24 md:px-12">
        <div className={background ? "-mt-8" : "pt-16"}>
          {pageIconName(page.icon) && (
            <span className="bg-card relative grid size-16 place-items-center rounded-2xl border shadow-xs">
              <PageIcon icon={page.icon} className="size-7" />
            </span>
          )}
          <h1 className="mt-4 text-4xl leading-tight font-bold tracking-[-0.025em]">{page.title || "Untitled"}</h1>
          <p className="text-muted-foreground mt-2 text-xs">Updated {updated.format(new Date(page.updated_at))} · Read-only</p>
        </div>
        <div className="mt-8">
          <PublicDoc doc={page.doc} />
        </div>
      </article>
    </div>
  );
}
