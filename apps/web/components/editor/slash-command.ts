import { Extension, type Editor, type Range } from "@tiptap/core";
import { PluginKey } from "@tiptap/pm/state";
import Suggestion from "@tiptap/suggestion";
import {
  ChevronRight,
  Code2,
  Heading1,
  Heading2,
  Heading3,
  ImageIcon,
  Lightbulb,
  List,
  ListChecks,
  ListOrdered,
  Minus,
  Pilcrow,
  Quote,
  Sparkles,
  Table,
  type LucideIcon,
} from "lucide-react";

import { suggestionRenderer, type SuggestionItem } from "@/components/editor/suggestion-list";

export interface SlashCommand extends SuggestionItem {
  keywords?: string[];
  run: (editor: Editor, range: Range) => void;
}

/** Extra commands supplied by the page (AI, image upload). */
export interface SlashHandlers {
  pickImage?: (editor: Editor) => void;
  ai?: { id: string; title: string; description: string; icon: LucideIcon; keywords?: string[]; run: (editor: Editor) => void }[];
}

function blockCommands(handlers: SlashHandlers): SlashCommand[] {
  const block = "Basic blocks";
  const commands: SlashCommand[] = [
    {
      id: "text",
      title: "Text",
      description: "Plain paragraph",
      icon: Pilcrow,
      group: block,
      keywords: ["paragraph", "p"],
      run: (e, r) => e.chain().focus().deleteRange(r).setParagraph().run(),
    },
    {
      id: "h1",
      title: "Heading 1",
      description: "Big section heading",
      icon: Heading1,
      group: block,
      keywords: ["title", "h1", "#"],
      run: (e, r) => e.chain().focus().deleteRange(r).setHeading({ level: 1 }).run(),
    },
    {
      id: "h2",
      title: "Heading 2",
      description: "Medium section heading",
      icon: Heading2,
      group: block,
      keywords: ["subtitle", "h2", "##"],
      run: (e, r) => e.chain().focus().deleteRange(r).setHeading({ level: 2 }).run(),
    },
    {
      id: "h3",
      title: "Heading 3",
      description: "Small section heading",
      icon: Heading3,
      group: block,
      keywords: ["h3", "###"],
      run: (e, r) => e.chain().focus().deleteRange(r).setHeading({ level: 3 }).run(),
    },
    {
      id: "bullets",
      title: "Bulleted list",
      description: "A simple list",
      icon: List,
      group: block,
      keywords: ["ul", "unordered", "-"],
      run: (e, r) => e.chain().focus().deleteRange(r).toggleBulletList().run(),
    },
    {
      id: "numbers",
      title: "Numbered list",
      description: "A list with numbers",
      icon: ListOrdered,
      group: block,
      keywords: ["ol", "ordered", "1."],
      run: (e, r) => e.chain().focus().deleteRange(r).toggleOrderedList().run(),
    },
    {
      id: "todo",
      title: "To-do list",
      description: "Track tasks with checkboxes",
      icon: ListChecks,
      group: block,
      keywords: ["task", "checkbox", "check", "[]"],
      run: (e, r) => e.chain().focus().deleteRange(r).toggleTaskList().run(),
    },
    {
      id: "toggle",
      title: "Toggle",
      description: "Content you can show or hide",
      icon: ChevronRight,
      group: block,
      keywords: ["details", "collapse", "accordion"],
      run: (e, r) => e.chain().focus().deleteRange(r).setDetails().run(),
    },
    {
      id: "quote",
      title: "Quote",
      description: "Capture a quote",
      icon: Quote,
      group: block,
      keywords: ["blockquote", ">"],
      run: (e, r) => e.chain().focus().deleteRange(r).toggleBlockquote().run(),
    },
    {
      id: "callout",
      title: "Callout",
      description: "Make something stand out",
      icon: Lightbulb,
      group: block,
      keywords: ["note", "tip", "info", "warning"],
      run: (e, r) => e.chain().focus().deleteRange(r).setCallout().run(),
    },
    {
      id: "code",
      title: "Code",
      description: "A code block with highlighting",
      icon: Code2,
      group: block,
      keywords: ["snippet", "```"],
      run: (e, r) => e.chain().focus().deleteRange(r).toggleCodeBlock().run(),
    },
    {
      id: "table",
      title: "Table",
      description: "Rows and columns",
      icon: Table,
      group: block,
      keywords: ["grid", "spreadsheet"],
      run: (e, r) => e.chain().focus().deleteRange(r).insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
    },
    {
      id: "divider",
      title: "Divider",
      description: "A line between sections",
      icon: Minus,
      group: block,
      keywords: ["hr", "line", "---"],
      run: (e, r) => e.chain().focus().deleteRange(r).setHorizontalRule().run(),
    },
  ];
  if (handlers.pickImage) {
    const pick = handlers.pickImage;
    commands.push({
      id: "image",
      title: "Image",
      description: "Upload a picture",
      icon: ImageIcon,
      group: "Media",
      keywords: ["picture", "photo", "upload"],
      run: (e, r) => {
        e.chain().focus().deleteRange(r).run();
        pick(e);
      },
    });
  }
  for (const ai of handlers.ai ?? []) {
    commands.unshift({
      id: ai.id,
      title: ai.title,
      description: ai.description,
      icon: ai.icon ?? Sparkles,
      group: "AI",
      keywords: ai.keywords,
      run: (e, r) => {
        e.chain().focus().deleteRange(r).run();
        ai.run(e);
      },
    });
  }
  return commands;
}

const squash = (s: string) => s.toLowerCase().replace(/[\s\-_]+/g, "");

/** "todo" finds "To-do list", "h2" finds "Heading 2": hyphens, spaces and case are ignored. */
function matches(command: SlashCommand, query: string): boolean {
  const q = squash(query);
  if (!q) return true;
  return [command.title, ...(command.keywords ?? [])].some((w) => squash(w).includes(q));
}

/** The "/" menu: type "/" at the start of a block (or after a space) to insert any block. */
export const SlashCommands = Extension.create<{ handlers: SlashHandlers }>({
  name: "slashCommands",
  addOptions() {
    return { handlers: {} };
  },
  addProseMirrorPlugins() {
    const handlers = this.options.handlers;
    return [
      Suggestion<SlashCommand>({
        editor: this.editor,
        pluginKey: new PluginKey("slashCommands"),
        char: "/",
        startOfLine: false,
        allowedPrefixes: [" "],
        items: ({ query }) => blockCommands(handlers).filter((c) => matches(c, query)),
        command: ({ editor, range, props }) => props.run(editor, range),
        render: suggestionRenderer("No matching blocks") as never,
      }),
    ];
  },
});
