import {
  BookOpen,
  CalendarDays,
  CircleCheck,
  CircleHelp,
  Info,
  Lightbulb,
  Pin,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";

/** Callout icons, cycled by clicking. The attribute keeps its old name ("emoji") so existing
 * documents still load; older emoji values map to the closest icon. */
export const CALLOUT_ICONS: Record<string, LucideIcon> = {
  idea: Lightbulb,
  info: Info,
  warning: TriangleAlert,
  success: CircleCheck,
  pin: Pin,
  question: CircleHelp,
  calendar: CalendarDays,
  book: BookOpen,
};
export const CALLOUT_ORDER = Object.keys(CALLOUT_ICONS);
const LEGACY: Record<string, string> = { "💡": "idea", "📌": "pin", "⚠️": "warning", "✅": "success", "❗": "warning", "📝": "info", "📅": "calendar", "❓": "question", "📚": "book" };

export function calloutKey(value: unknown): string {
  const v = String(value ?? "idea");
  return CALLOUT_ICONS[v] ? v : (LEGACY[v] ?? "idea");
}
