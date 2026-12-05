import {
  Calendar,
  CheckSquare,
  CircleDot,
  Hash,
  Link2,
  ListTodo,
  type LucideIcon,
  Sparkles,
  Tags,
  Text,
  User,
  Waypoints,
} from "lucide-react";

/** A date as YYYY-MM-DD in the viewer's time zone. */
export function localISODate(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** YYYY-MM-DD -> a local Date at midnight (not UTC, which can land on the previous day). */
export function parseISODate(value: string): Date {
  const [y, m, d] = value.split("-").map(Number);
  return new Date(y!, (m ?? 1) - 1, d ?? 1);
}

export function formatDate(value: string): string {
  const d = parseISODate(value);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) });
}

export function formatNumber(value: number, format?: string): string {
  switch (format) {
    case "percent":
      return `${value.toLocaleString(undefined, { maximumFractionDigits: 2 })}%`;
    case "dollar":
      return value.toLocaleString(undefined, { style: "currency", currency: "USD" });
    case "euro":
      return value.toLocaleString(undefined, { style: "currency", currency: "EUR" });
    case "rupee":
      return value.toLocaleString(undefined, { style: "currency", currency: "INR" });
    default:
      return value.toLocaleString(undefined, { maximumFractionDigits: 6 });
  }
}

export const PROPERTY_TYPES = [
  { type: "text", label: "Text", icon: Text },
  { type: "number", label: "Number", icon: Hash },
  { type: "select", label: "Select", icon: CircleDot },
  { type: "multi_select", label: "Multi-select", icon: Tags },
  { type: "date", label: "Date", icon: Calendar },
  { type: "person", label: "Person", icon: User },
  { type: "checkbox", label: "Checkbox", icon: CheckSquare },
  { type: "url", label: "URL", icon: Link2 },
  { type: "relation", label: "Relation", icon: Waypoints },
  { type: "ai", label: "AI", icon: Sparkles },
] as const;

export function typeIcon(type: string): LucideIcon {
  return PROPERTY_TYPES.find((t) => t.type === type)?.icon ?? ListTodo;
}

/** Badge colours for select options (light and dark). */
export const OPTION_COLORS: Record<string, string> = {
  gray: "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
  brown: "bg-amber-100/70 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
  orange: "bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-300",
  yellow: "bg-yellow-100 text-yellow-800 dark:bg-yellow-950 dark:text-yellow-300",
  green: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  blue: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300",
  purple: "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300",
  pink: "bg-pink-100 text-pink-800 dark:bg-pink-950 dark:text-pink-300",
  red: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
};
export const COLOR_NAMES = Object.keys(OPTION_COLORS);

export function optionClass(color: string | undefined): string {
  return OPTION_COLORS[color ?? "gray"] ?? OPTION_COLORS.gray!;
}

/** Operators offered in the filter bar, by property type. */
export const OPERATORS: Record<string, { op: string; label: string }[]> = {
  text: [
    { op: "contains", label: "contains" },
    { op: "not_contains", label: "does not contain" },
    { op: "equals", label: "is" },
    { op: "not_equals", label: "is not" },
    { op: "is_empty", label: "is empty" },
    { op: "is_not_empty", label: "is not empty" },
  ],
  number: [
    { op: "equals", label: "=" },
    { op: "not_equals", label: "≠" },
    { op: "gt", label: ">" },
    { op: "gte", label: "≥" },
    { op: "lt", label: "<" },
    { op: "lte", label: "≤" },
    { op: "is_empty", label: "is empty" },
    { op: "is_not_empty", label: "is not empty" },
  ],
  select: [
    { op: "equals", label: "is" },
    { op: "not_equals", label: "is not" },
    { op: "is_empty", label: "is empty" },
    { op: "is_not_empty", label: "is not empty" },
  ],
  multi_select: [
    { op: "contains", label: "contains" },
    { op: "not_contains", label: "does not contain" },
    { op: "is_empty", label: "is empty" },
    { op: "is_not_empty", label: "is not empty" },
  ],
  date: [
    { op: "within", label: "is within" },
    { op: "equals", label: "is" },
    { op: "before", label: "is before" },
    { op: "after", label: "is after" },
    { op: "on_or_before", label: "is on or before" },
    { op: "on_or_after", label: "is on or after" },
    { op: "is_empty", label: "is empty" },
    { op: "is_not_empty", label: "is not empty" },
  ],
  checkbox: [
    { op: "is_checked", label: "is checked" },
    { op: "is_not_checked", label: "is not checked" },
  ],
};
OPERATORS.title = OPERATORS.text!;
OPERATORS.url = OPERATORS.text!;
OPERATORS.ai = OPERATORS.text!;
OPERATORS.person = OPERATORS.select!;
OPERATORS.relation = OPERATORS.multi_select!;

export const DATE_RANGES = [
  { value: "today", label: "Today" },
  { value: "tomorrow", label: "Tomorrow" },
  { value: "yesterday", label: "Yesterday" },
  { value: "this_week", label: "This week" },
  { value: "next_week", label: "Next week" },
  { value: "last_week", label: "Last week" },
  { value: "this_month", label: "This month" },
  { value: "next_month", label: "Next month" },
  { value: "last_month", label: "Last month" },
  { value: "next_7_days", label: "Next 7 days" },
  { value: "past_7_days", label: "Past 7 days" },
  { value: "next_30_days", label: "Next 30 days" },
  { value: "past_30_days", label: "Past 30 days" },
];

export function needsValue(op: string): boolean {
  return !["is_empty", "is_not_empty", "is_checked", "is_not_checked"].includes(op);
}
