import { BookOpenCheck, Quote, ShieldCheck } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";

import { Logo } from "@/components/brand/logo";

const POINTS = [
  { icon: BookOpenCheck, title: "Answers from your sources", text: "PDFs, documents, web pages and videos, in one place." },
  { icon: Quote, title: "Every claim is cited", text: "Click a citation to open the exact page or moment." },
  { icon: ShieldCheck, title: "Private workspaces", text: "Your team's knowledge stays in your workspace." },
];

/** Split layout for sign-in, sign-up and password pages: the form, and a product showcase. */
export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-svh lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="relative flex flex-col px-6 py-6 sm:px-10">
        <div className="flex items-center justify-between">
          <Logo />
          <Link href="/" className="text-muted-foreground hover:text-foreground text-sm">
            Back to home
          </Link>
        </div>
        <main className="flex flex-1 items-center justify-center py-10">
          <div className="w-full max-w-sm">{children}</div>
        </main>
        <p className="text-muted-foreground text-center text-xs">© {new Date().getFullYear()} Elucen</p>
      </div>

      <aside className="relative hidden overflow-hidden bg-zinc-950 text-zinc-50 lg:block" aria-label="About Elucen">
        <Image
          src="/photos/library.webp"
          alt="A library with tall bookshelves and a spiral staircase"
          fill
          priority
          sizes="55vw"
          className="object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-zinc-950 via-zinc-950/70 to-zinc-950/30" aria-hidden />
        <div className="absolute inset-0 bg-gradient-to-br from-indigo-950/40 via-transparent to-fuchsia-950/30" aria-hidden />
        <div className="relative z-10 flex h-full flex-col justify-end p-12 xl:p-16">
          <p className="text-sm font-medium text-violet-200">Your knowledge, verified</p>
          <h2 className="mt-3 max-w-md text-4xl leading-tight font-semibold tracking-tight">
            Ask questions. Get answers you can check.
          </h2>
          <ul className="mt-10 grid max-w-md gap-5">
            {POINTS.map(({ icon: Icon, title, text }) => (
              <li key={title} className="flex gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/10 ring-1 ring-white/20 backdrop-blur">
                  <Icon className="size-4 text-violet-100" aria-hidden />
                </span>
                <span>
                  <span className="block text-sm font-medium">{title}</span>
                  <span className="block text-sm text-zinc-300">{text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </aside>
    </div>
  );
}
