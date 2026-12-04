"use client";

import type { Editor } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import {
  ArrowDownToLine,
  BookOpenCheck,
  Bold,
  Check,
  Code,
  Italic,
  Languages,
  List,
  MessageCircleQuestion,
  MessageSquarePlus,
  Minimize2,
  PenLine,
  RefreshCw,
  Replace,
  SpellCheck,
  Sparkles,
  Strikethrough,
  Table,
  Wand2,
  X,
  Maximize2,
  Mic2,
  AlignLeft,
} from "lucide-react";
import { useState } from "react";

import { AnswerMarkdown } from "@/components/chat/answer-markdown";
import type { EditorAddons } from "@/components/pages/page-view";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { draftToMarkdown, usePageAi, type PageAiKind } from "@/hooks/use-page-ai";
import { savePageVersion } from "@/hooks/use-pages";
import { cn } from "@/lib/utils";

type Mode = "replace" | "insert";
interface Job {
  kind: PageAiKind;
  label: string;
  body: Record<string, unknown>;
  mode: Mode;
  from: number;
  to: number;
}
type PromptKind = "draft" | "custom";

const LANGUAGES = ["English", "Hindi", "Malayalam", "Tamil", "Spanish", "French", "German", "Arabic", "Japanese", "Chinese"];
const TONES = ["professional", "friendly", "confident", "casual", "formal", "simple"];

function selectionText(editor: Editor): { text: string; from: number; to: number } {
  const { from, to } = editor.state.selection;
  return { text: editor.state.doc.textBetween(from, to, "\n\n"), from, to };
}

/** The AI tools for a page: "/" commands, the selection menu, a preview panel and "Ask this page". */
export function usePageAiAddons(workspaceId: string, pageId: string, canEdit: boolean): EditorAddons {
  const ai = usePageAi(workspaceId, pageId);
  const [job, setJob] = useState<Job | null>(null);
  const [prompt, setPrompt] = useState<{ kind: PromptKind; from: number; to: number } | null>(null);
  const [askOpen, setAskOpen] = useState(false);

  function start(editor: Editor, next: Omit<Job, "from" | "to">, range?: { from: number; to: number }) {
    const sel = range ?? selectionText(editor);
    const j = { ...next, from: sel.from, to: sel.to };
    setPrompt(null);
    setJob(j);
    void ai.run(j.kind, j.body);
  }

  function transform(editor: Editor, action: string, label: string, extra: Record<string, unknown> = {}) {
    const sel = selectionText(editor);
    if (!sel.text.trim()) return;
    start(editor, { kind: "write", label, body: { action, text: sel.text, ...extra }, mode: "replace" }, sel);
  }

  async function apply(editor: Editor, mode: Mode) {
    if (!job || !ai.result) return;
    // Keep the page as it was, so the AI edit can be undone from version history.
    await savePageVersion(workspaceId, pageId, "ai_edit").catch(() => {});
    const markdown = job.kind === "draft" ? draftToMarkdown(ai.result.text, ai.result.citations) : ai.result.text;
    const chain = editor.chain().focus();
    if (mode === "replace" && job.to > job.from) chain.insertContentAt({ from: job.from, to: job.to }, markdown, { contentType: "markdown" });
    else chain.insertContentAt(mode === "insert" ? job.to : job.from, markdown, { contentType: "markdown" });
    chain.run();
    setJob(null);
    ai.reset();
  }

  const slash: EditorAddons["slash"] = canEdit
    ? {
        ai: [
          {
            id: "ai-continue",
            title: "Continue writing",
            description: "AI writes the next paragraph",
            icon: PenLine,
            keywords: ["ai", "continue", "next"],
            run: (editor) => {
              const pos = editor.state.selection.from;
              const before = editor.state.doc.textBetween(0, pos, "\n\n");
              start(editor, { kind: "write", label: "Continue writing", body: { action: "continue", text: before || " " }, mode: "insert" }, { from: pos, to: pos });
            },
          },
          {
            id: "ai-draft",
            title: "Draft from sources",
            description: "A cited section from your documents",
            icon: BookOpenCheck,
            keywords: ["ai", "draft", "cite", "sources", "research"],
            run: (editor) => {
              const pos = editor.state.selection.from;
              setPrompt({ kind: "draft", from: pos, to: pos });
            },
          },
          {
            id: "ai-custom",
            title: "Ask AI to write",
            description: "Describe what you want",
            icon: Wand2,
            keywords: ["ai", "write", "generate", "ask"],
            run: (editor) => {
              const pos = editor.state.selection.from;
              setPrompt({ kind: "custom", from: pos, to: pos });
            },
          },
          {
            id: "ai-summary",
            title: "Summarise this page",
            description: "Insert a short summary here",
            icon: AlignLeft,
            keywords: ["ai", "summary", "tldr"],
            run: (editor) => {
              const pos = editor.state.selection.from;
              const text = editor.state.doc.textBetween(0, editor.state.doc.content.size, "\n\n");
              start(editor, { kind: "write", label: "Summary", body: { action: "summarize", text }, mode: "insert" }, { from: pos, to: pos });
            },
          },
        ],
      }
    : undefined;

  const panel: NonNullable<EditorAddons["panel"]> = (editor, extras) => (
    <>
      {canEdit && (
        <BubbleMenu
          editor={editor}
          shouldShow={({ editor: e, state }) => e.isEditable && !state.selection.empty && !job && !e.isActive("codeBlock")}
          options={{ placement: "top" }}
          className="bg-popover no-print z-40 flex items-center gap-0.5 rounded-lg border p-1 shadow-lg"
        >
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="ghost" className="h-7 gap-1.5 px-2 text-xs font-medium">
                <Sparkles className="size-3.5 text-amber-500" /> Ask AI
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-56">
              <DropdownMenuItem onSelect={() => transform(editor, "improve", "Improve writing")}>
                <Sparkles className="size-4" /> Improve writing
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => transform(editor, "fix", "Fix spelling and grammar")}>
                <SpellCheck className="size-4" /> Fix spelling and grammar
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => transform(editor, "shorten", "Make shorter")}>
                <Minimize2 className="size-4" /> Make shorter
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => transform(editor, "expand", "Make longer")}>
                <Maximize2 className="size-4" /> Make longer
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => transform(editor, "summarize", "Summarise")}>
                <AlignLeft className="size-4" /> Summarise
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => transform(editor, "list", "Turn into a list")}>
                <List className="size-4" /> Turn into a list
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => transform(editor, "table", "Turn into a table")}>
                <Table className="size-4" /> Turn into a table
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  <Languages className="size-4" /> Translate
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  {LANGUAGES.map((l) => (
                    <DropdownMenuItem key={l} onSelect={() => transform(editor, "translate", `Translate to ${l}`, { language: l })}>
                      {l}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  <Mic2 className="size-4" /> Change tone
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent>
                  {TONES.map((t) => (
                    <DropdownMenuItem key={t} className="capitalize" onSelect={() => transform(editor, "tone", `Make it ${t}`, { tone: t })}>
                      {t}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            </DropdownMenuContent>
          </DropdownMenu>
          {extras?.onComment && (
            <Button size="sm" variant="ghost" className="h-7 gap-1.5 px-2 text-xs font-medium" onClick={extras.onComment}>
              <MessageSquarePlus className="size-3.5" /> Comment
            </Button>
          )}
          <span className="bg-border mx-0.5 h-5 w-px" />
          {[
            { icon: Bold, label: "Bold", mark: "bold", run: () => editor.chain().focus().toggleBold().run() },
            { icon: Italic, label: "Italic", mark: "italic", run: () => editor.chain().focus().toggleItalic().run() },
            { icon: Strikethrough, label: "Strikethrough", mark: "strike", run: () => editor.chain().focus().toggleStrike().run() },
            { icon: Code, label: "Code", mark: "code", run: () => editor.chain().focus().toggleCode().run() },
          ].map(({ icon: Icon, label, mark, run }) => (
            <Button
              key={mark}
              size="icon"
              variant="ghost"
              aria-label={label}
              aria-pressed={editor.isActive(mark)}
              className={cn("size-7", editor.isActive(mark) && "bg-muted")}
              onClick={run}
            >
              <Icon className="size-3.5" />
            </Button>
          ))}
        </BubbleMenu>
      )}

      {/* Prompt for "Draft from sources" and "Ask AI to write" */}
      {prompt && (
        <AiDock>
          <form
            className="flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const value = String(new FormData(e.currentTarget).get("prompt") ?? "").trim();
              if (!value) return;
              if (prompt.kind === "draft") {
                start(editor, { kind: "draft", label: `Draft: ${value}`, body: { prompt: value }, mode: "insert" }, prompt);
              } else {
                const context = editor.state.doc.textBetween(0, prompt.from, "\n\n").slice(-4000);
                start(
                  editor,
                  { kind: "write", label: value, body: { action: "custom", instruction: value, text: context || " " }, mode: "insert" },
                  prompt,
                );
              }
            }}
          >
            {prompt.kind === "draft" ? (
              <BookOpenCheck className="text-muted-foreground size-4 shrink-0" />
            ) : (
              <Wand2 className="text-muted-foreground size-4 shrink-0" />
            )}
            <Input
              name="prompt"
              autoFocus
              autoComplete="off"
              maxLength={1000}
              placeholder={
                prompt.kind === "draft"
                  ? "What should the section cover? e.g. “Key findings on pricing”"
                  : "What should AI write? e.g. “An intro paragraph for this plan”"
              }
              className="h-9 border-0 bg-transparent shadow-none focus-visible:ring-0"
              onKeyDown={(e) => e.key === "Escape" && setPrompt(null)}
            />
            <Button type="submit" size="sm">
              {prompt.kind === "draft" ? "Draft" : "Write"}
            </Button>
            <Button type="button" size="icon" variant="ghost" className="size-8" aria-label="Cancel" onClick={() => setPrompt(null)}>
              <X className="size-4" />
            </Button>
          </form>
        </AiDock>
      )}

      {/* Result preview */}
      {job && ai.result && (
        <AiDock>
          <div className="flex items-center gap-2 text-xs">
            <Sparkles className="size-3.5 text-amber-500" />
            <span className="text-muted-foreground min-w-0 flex-1 truncate font-medium">{job.label}</span>
            {ai.result.status === "running" && <span className="text-muted-foreground animate-pulse">Writing…</span>}
          </div>
          <div className="mt-2 max-h-72 overflow-y-auto rounded-md border bg-background/60 px-3 py-2">
            {ai.result.status === "error" ? (
              <p className="text-destructive text-sm">{ai.result.error}</p>
            ) : ai.result.text ? (
              <AnswerMarkdown text={ai.result.text} citations={ai.result.citations} />
            ) : (
              <p className="text-muted-foreground animate-pulse text-sm">{job.kind === "draft" ? "Reading your sources…" : "Thinking…"}</p>
            )}
          </div>
          <div className="mt-2 flex flex-wrap justify-end gap-1.5">
            <Button size="sm" variant="ghost" onClick={() => (setJob(null), ai.reset())}>
              <X className="size-3.5" /> Discard
            </Button>
            <Button size="sm" variant="ghost" disabled={ai.result.status === "running"} onClick={() => void ai.run(job.kind, job.body)}>
              <RefreshCw className="size-3.5" /> Try again
            </Button>
            {job.to > job.from && (
              <Button size="sm" variant="outline" disabled={ai.result.status !== "done"} onClick={() => void apply(editor, "insert")}>
                <ArrowDownToLine className="size-3.5" /> Insert below
              </Button>
            )}
            <Button size="sm" disabled={ai.result.status !== "done"} onClick={() => void apply(editor, job.to > job.from ? "replace" : "insert")}>
              {job.to > job.from ? <Replace className="size-3.5" /> : <Check className="size-3.5" />}
              {job.to > job.from ? "Replace selection" : "Insert"}
            </Button>
          </div>
        </AiDock>
      )}

      <Button
        variant="outline"
        size="sm"
        className="no-print bg-background fixed right-6 bottom-6 z-30 h-9 gap-1.5 rounded-full shadow-md"
        onClick={() => setAskOpen(true)}
      >
        <MessageCircleQuestion className="size-4" /> Ask this page
      </Button>
      <AskPageSheet open={askOpen} onOpenChange={setAskOpen} workspaceId={workspaceId} pageId={pageId} />
    </>
  );

  return { slash, panel };
}

function AiDock({ children }: { children: React.ReactNode }) {
  return (
    <div className="no-print fixed inset-x-0 bottom-6 z-40 flex justify-center px-4">
      <div className="bg-popover w-full max-w-2xl rounded-xl border p-3 shadow-2xl">{children}</div>
    </div>
  );
}

function AskPageSheet({
  open,
  onOpenChange,
  workspaceId,
  pageId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceId: string;
  pageId: string;
}) {
  const ai = usePageAi(workspaceId, pageId);
  const [turns, setTurns] = useState<{ role: "user" | "assistant"; content: string }[]>([]);
  const [draft, setDraft] = useState("");
  const busy = ai.result?.status === "running";

  async function ask(question: string) {
    const history = turns;
    setTurns([...history, { role: "user", content: question }]);
    setDraft("");
    const result = await ai.run("ask", { question, history });
    setTurns((t) => [...t, { role: "assistant", content: result.status === "error" ? (result.error ?? "Something went wrong.") : result.text }]);
    ai.reset();
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex w-full flex-col gap-0 p-0 sm:max-w-md">
        <SheetHeader className="border-b">
          <SheetTitle className="flex items-center gap-2">
            <MessageCircleQuestion className="size-4" /> Ask this page
          </SheetTitle>
        </SheetHeader>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
          {turns.length === 0 && !busy && (
            <div className="text-muted-foreground grid gap-2 text-sm">
              <p>Ask anything about this page.</p>
              {["Summarise this page", "What are the open questions?", "List the action items"].map((q) => (
                <button key={q} type="button" className="hover:bg-muted w-fit rounded-md border px-2.5 py-1 text-left" onClick={() => void ask(q)}>
                  {q}
                </button>
              ))}
            </div>
          )}
          {turns.map((t, i) =>
            t.role === "user" ? (
              <div key={i} className="bg-foreground text-background ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm px-3.5 py-2 text-sm">
                {t.content}
              </div>
            ) : (
              <AnswerMarkdown key={i} text={t.content} citations={[]} />
            ),
          )}
          {busy && (ai.result?.text ? <AnswerMarkdown text={ai.result.text} citations={[]} /> : <p className="text-muted-foreground animate-pulse text-sm">Reading the page…</p>)}
        </div>
        <form
          className="flex gap-2 border-t p-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (draft.trim() && !busy) void ask(draft.trim());
          }}
        >
          <Input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Ask about this page…" maxLength={2000} />
          <Button type="submit" disabled={!draft.trim() || busy}>
            Ask
          </Button>
        </form>
      </SheetContent>
    </Sheet>
  );
}
