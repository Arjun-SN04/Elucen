import { BookOpen, CalendarDays, FlaskConical, Rocket, type LucideIcon } from "lucide-react";

import type { PageDoc } from "@/hooks/use-pages";

type Block = Record<string, unknown>;

const text = (t: string) => ({ type: "text", text: t });
const p = (t = ""): Block => (t ? { type: "paragraph", content: [text(t)] } : { type: "paragraph" });
const h = (level: 1 | 2 | 3, t: string): Block => ({ type: "heading", attrs: { level }, content: [text(t)] });
const bullets = (...items: string[]): Block => ({
  type: "bulletList",
  content: items.map((i) => ({ type: "listItem", content: [p(i)] })),
});
const todos = (...items: string[]): Block => ({
  type: "taskList",
  content: items.map((i) => ({ type: "taskItem", attrs: { checked: false }, content: [p(i)] })),
});
const callout = (icon: string, t: string): Block => ({ type: "callout", attrs: { emoji: icon }, content: [p(t)] });
const doc = (...content: Block[]): PageDoc => ({ type: "doc", content });

export interface PageTemplate {
  id: string;
  title: string;
  icon: LucideIcon;
  description: string;
  doc: PageDoc;
}

export const PAGE_TEMPLATES: PageTemplate[] = [
  {
    id: "meeting",
    title: "Meeting notes",
    icon: CalendarDays,
    description: "Agenda, notes, decisions and action items",
    doc: doc(
      callout("calendar", "Date: · Attendees: "),
      h(2, "Agenda"),
      bullets(""),
      h(2, "Notes"),
      p(),
      h(2, "Decisions"),
      bullets(""),
      h(2, "Action items"),
      todos(""),
    ),
  },
  {
    id: "research",
    title: "Research summary",
    icon: FlaskConical,
    description: "Question, findings with sources, and open questions",
    doc: doc(
      callout("question", "Research question: "),
      h(2, "Key findings"),
      bullets(""),
      h(2, "Evidence"),
      p("Type “/” and choose “Draft from sources” to pull cited passages from your workspace."),
      h(2, "Open questions"),
      bullets(""),
      h(2, "Next steps"),
      todos(""),
    ),
  },
  {
    id: "project",
    title: "Project plan",
    icon: Rocket,
    description: "Goals, scope, milestones, risks and owners",
    doc: doc(
      h(2, "Goal"),
      p(),
      h(2, "Scope"),
      bullets("In scope: ", "Out of scope: "),
      h(2, "Milestones"),
      todos("", ""),
      h(2, "Risks"),
      bullets(""),
      h(2, "Team"),
      bullets("Owner: "),
    ),
  },
  {
    id: "reading",
    title: "Reading notes",
    icon: BookOpen,
    description: "Summary, key ideas, quotes and your takeaways",
    doc: doc(
      callout("book", "Source: · Author: "),
      h(2, "Summary"),
      p(),
      h(2, "Key ideas"),
      bullets(""),
      h(2, "Quotes"),
      { type: "blockquote", content: [p()] },
      h(2, "My takeaways"),
      bullets(""),
    ),
  },
];
