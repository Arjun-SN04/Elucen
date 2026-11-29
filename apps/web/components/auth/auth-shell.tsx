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

      <aside className="relative hidden overflow-hidden bg-zinc-950 text-zinc-50 lg:flex lg:flex-col" aria-label="About Elucen">
        <div className="bg-grid absolute inset-0 opacity-40 [--foreground:white]" aria-hidden />
        <div className="brand-glow absolute -top-24 -right-24 size-[28rem]" aria-hidden />
        <div className="brand-glow absolute -bottom-40 left-10 size-[24rem] opacity-60" aria-hidden />
        <div className="relative z-10 flex flex-1 flex-col justify-between gap-10 p-12">
          <div className="max-w-md">
            <p className="text-sm font-medium text-violet-300">Your knowledge, verified</p>
            <h2 className="mt-3 text-3xl leading-tight font-semibold tracking-tight">
              Ask questions. Get answers you can check.
            </h2>
            <ul className="mt-8 grid gap-5">
              {POINTS.map(({ icon: Icon, title, text }) => (
                <li key={title} className="flex gap-3">
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-white/10 ring-1 ring-white/15">
                    <Icon className="size-4 text-violet-200" aria-hidden />
                  </span>
                  <span>
                    <span className="block text-sm font-medium">{title}</span>
                    <span className="block text-sm text-zinc-400">{text}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <div className="relative -mr-24 -mb-24 overflow-hidden rounded-tl-xl border border-white/10 shadow-2xl shadow-black/50">
            <Image
              src="/landing/chat-dark.png"
              alt="Elucen answering a question with citations, with the cited PDF page open beside it"
              width={1600}
              height={1000}
              className="w-full"
              priority
            />
          </div>
        </div>
      </aside>
    </div>
  );
}
