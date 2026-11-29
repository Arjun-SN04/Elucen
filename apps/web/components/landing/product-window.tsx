import { ChevronLeft, ChevronRight, FileText, Globe, Hash, Home, Library, MessageSquare, PlayCircle } from "lucide-react";

import { LogoMark } from "@/components/brand/logo";

/**
 * A static, coded mock of the Elucen app (chat with a cited answer and the source open beside
 * it), used as the hero visual. Coded rather than screenshotted so it stays crisp and themed.
 */
export function ProductWindow() {
  return (
    <div className="bg-background text-foreground overflow-hidden rounded-xl border shadow-2xl shadow-black/25 ring-1 ring-black/5" aria-hidden>
      {/* Title bar */}
      <div className="bg-muted/70 flex h-9 items-center gap-1.5 border-b px-3.5">
        <span className="size-3 rounded-full bg-[#ff5f57]" />
        <span className="size-3 rounded-full bg-[#febc2e]" />
        <span className="size-3 rounded-full bg-[#28c840]" />
      </div>
      <div className="grid h-[25rem] grid-cols-[11rem_1fr] text-left text-[12px] md:h-[28rem] md:grid-cols-[12.5rem_1fr_1fr]">
        {/* Sidebar */}
        <div className="bg-muted/40 hidden flex-col gap-0.5 border-r p-2.5 sm:flex">
          <div className="mb-3 flex items-center gap-2 px-1.5 pt-1">
            <LogoMark className="size-5" />
            <span className="truncate font-semibold">Product Research</span>
          </div>
          {[
            { icon: Home, label: "Home" },
            { icon: MessageSquare, label: "Chat", active: true },
            { icon: Library, label: "Sources" },
          ].map(({ icon: Icon, label, active }) => (
            <span key={label} className={`flex items-center gap-2 rounded-md px-2 py-1.5 ${active ? "bg-background font-medium shadow-sm" : "text-muted-foreground"}`}>
              <Icon className="size-3.5" /> {label}
            </span>
          ))}
          <span className="text-muted-foreground mt-4 px-2 text-[10px] font-medium tracking-wide uppercase">Sources</span>
          {[
            { icon: FileText, label: "Market report 2026.pdf", tone: "text-red-500" },
            { icon: FileText, label: "Customer interviews.docx", tone: "text-blue-500" },
            { icon: Globe, label: "Competitor pricing", tone: "text-emerald-500" },
            { icon: PlayCircle, label: "Launch keynote", tone: "text-red-500" },
            { icon: Hash, label: "Team notes.md", tone: "text-muted-foreground" },
          ].map(({ icon: Icon, label, tone }) => (
            <span key={label} className="text-muted-foreground flex items-center gap-2 truncate rounded-md px-2 py-1">
              <Icon className={`size-3.5 shrink-0 ${tone}`} /> <span className="truncate">{label}</span>
            </span>
          ))}
        </div>

        {/* Chat */}
        <div className="flex min-w-0 flex-col p-5">
          <div className="ml-auto max-w-[85%] rounded-2xl rounded-br-sm bg-zinc-900 px-3.5 py-2 text-white dark:bg-zinc-100 dark:text-zinc-900">
            Which customer segment grew fastest last year?
          </div>
          <div className="mt-5 flex gap-2.5">
            <LogoMark className="size-6" />
            <div className="min-w-0 leading-relaxed">
              <p>
                <span className="font-semibold">Mid-sized teams</span> grew fastest, up 38% year over year
                <Cite n={1} />, driven mostly by adoption in operations and support roles
                <Cite n={2} />.
              </p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                <SourceChip n={1} label="Market report 2026" where="p. 14" />
                <SourceChip n={2} label="Customer interviews" where="Findings" />
              </div>
            </div>
          </div>
          <div className="text-muted-foreground mt-auto rounded-xl border px-3 py-2.5">Ask a question about your sources…</div>
        </div>

        {/* Source viewer */}
        <div className="bg-muted/30 hidden min-w-0 flex-col border-l md:flex">
          <div className="flex items-center justify-between border-b px-4 py-2.5">
            <span className="flex items-center gap-2 font-medium">
              <FileText className="size-3.5 text-red-500" /> Market report 2026
            </span>
            <span className="text-muted-foreground flex items-center gap-1">
              <ChevronLeft className="size-3.5" /> p. 14 <ChevronRight className="size-3.5" />
            </span>
          </div>
          <div className="m-4 flex-1 rounded-md border bg-white p-5 text-[10.5px] leading-[1.7] text-zinc-600 shadow-sm dark:bg-zinc-950 dark:text-zinc-400">
            <p className="mb-2 text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">3.2 Growth by segment</p>
            <p>
              Enterprise accounts remained the largest segment by revenue, while small teams were broadly flat across the
              year.{" "}
              <mark className="rounded-sm bg-amber-200/80 px-0.5 text-zinc-900 dark:bg-amber-400/30 dark:text-zinc-100">
                Mid-sized teams grew fastest, increasing 38% year over year.
              </mark>{" "}
              Most new seats came from operations and support functions.
            </p>
            <div className="mt-4 grid gap-1.5" aria-hidden>
              {[92, 80, 86, 64].map((w, i) => (
                <div key={i} className="h-1.5 rounded-full bg-zinc-100 dark:bg-zinc-800" style={{ width: `${w}%` }} />
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Cite({ n }: { n: number }) {
  return (
    <span className="mx-0.5 inline-grid size-[15px] translate-y-[-1px] place-items-center rounded-full bg-zinc-900 align-middle text-[9px] font-semibold text-white dark:bg-zinc-100 dark:text-zinc-900">
      {n}
    </span>
  );
}

function SourceChip({ n, label, where }: { n: number; label: string; where: string }) {
  return (
    <span className="bg-background inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px]">
      <span className="font-semibold">{n}</span>
      <FileText className="size-3 text-red-500" />
      {label}
      <span className="text-muted-foreground">{where}</span>
    </span>
  );
}
