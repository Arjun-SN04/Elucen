import {
  Archive,
  BarChart3,
  BookOpen,
  Brain,
  Briefcase,
  CalendarDays,
  Camera,
  CircleCheck,
  ClipboardList,
  Code,
  Coffee,
  Compass,
  DollarSign,
  FileText,
  FlaskConical,
  Flag,
  Folder,
  Globe,
  GraduationCap,
  Hammer,
  Headphones,
  Heart,
  Home,
  Key,
  Landmark,
  Lightbulb,
  ListChecks,
  Map,
  Megaphone,
  MessagesSquare,
  Microscope,
  NotebookPen,
  Palette,
  PenLine,
  Pin,
  Puzzle,
  Receipt,
  Rocket,
  Scale,
  Sprout,
  Star,
  Target,
  TrendingUp,
  Users,
  Video,
  Zap,
  type LucideIcon,
} from "lucide-react";

/**
 * Page icons are Lucide icon names stored in `page.icon` (max 64 chars on the API).
 * Pages saved with an emoji before icons were introduced map to the closest icon.
 */
export const PAGE_ICONS: Record<string, { icon: LucideIcon; label: string }> = {
  "file-text": { icon: FileText, label: "Page document" },
  "notebook-pen": { icon: NotebookPen, label: "Notes notebook" },
  "pen-line": { icon: PenLine, label: "Write draft" },
  "book-open": { icon: BookOpen, label: "Book reading" },
  "calendar-days": { icon: CalendarDays, label: "Calendar meeting date" },
  "messages-square": { icon: MessagesSquare, label: "Discussion chat meeting" },
  users: { icon: Users, label: "People team attendees" },
  "clipboard-list": { icon: ClipboardList, label: "Agenda clipboard list" },
  "list-checks": { icon: ListChecks, label: "Tasks checklist todo" },
  "circle-check": { icon: CircleCheck, label: "Done check" },
  pin: { icon: Pin, label: "Pin" },
  lightbulb: { icon: Lightbulb, label: "Idea" },
  target: { icon: Target, label: "Goal target" },
  flag: { icon: Flag, label: "Milestone flag" },
  rocket: { icon: Rocket, label: "Launch project rocket" },
  "flask-conical": { icon: FlaskConical, label: "Experiment lab research" },
  microscope: { icon: Microscope, label: "Research science" },
  brain: { icon: Brain, label: "Think brain" },
  "bar-chart-3": { icon: BarChart3, label: "Chart data report" },
  "trending-up": { icon: TrendingUp, label: "Growth trend" },
  folder: { icon: Folder, label: "Folder files" },
  archive: { icon: Archive, label: "Archive" },
  briefcase: { icon: Briefcase, label: "Work business" },
  landmark: { icon: Landmark, label: "Policy government law" },
  scale: { icon: Scale, label: "Legal scales" },
  "graduation-cap": { icon: GraduationCap, label: "Study school course" },
  hammer: { icon: Hammer, label: "Build tools" },
  code: { icon: Code, label: "Code engineering" },
  globe: { icon: Globe, label: "Web world" },
  palette: { icon: Palette, label: "Design art" },
  video: { icon: Video, label: "Video film" },
  headphones: { icon: Headphones, label: "Audio podcast" },
  camera: { icon: Camera, label: "Photo camera" },
  receipt: { icon: Receipt, label: "Invoice receipt" },
  "dollar-sign": { icon: DollarSign, label: "Money finance budget" },
  megaphone: { icon: Megaphone, label: "Announcement" },
  map: { icon: Map, label: "Map plan roadmap" },
  compass: { icon: Compass, label: "Direction strategy" },
  puzzle: { icon: Puzzle, label: "Puzzle problem" },
  key: { icon: Key, label: "Key access" },
  star: { icon: Star, label: "Star favourite" },
  zap: { icon: Zap, label: "Quick lightning" },
  heart: { icon: Heart, label: "Heart" },
  home: { icon: Home, label: "Home" },
  sprout: { icon: Sprout, label: "Growth plant" },
  coffee: { icon: Coffee, label: "Coffee break" },
};

const LEGACY_EMOJI: Record<string, string> = {
  "📄": "file-text", "📝": "notebook-pen", "📚": "book-open", "📖": "book-open", "🗓️": "calendar-days",
  "🗓": "calendar-days", "📅": "calendar-days", "📆": "calendar-days", "✅": "circle-check", "📌": "pin",
  "💡": "lightbulb", "🔬": "microscope", "🧪": "flask-conical", "🚀": "rocket", "🎯": "target",
  "📊": "bar-chart-3", "📈": "trending-up", "🗂️": "folder", "🧠": "brain", "⭐": "star", "🔥": "zap",
  "💼": "briefcase", "🏛️": "landmark", "⚖️": "scale", "🎓": "graduation-cap", "✏️": "pen-line",
  "🛠️": "hammer", "💻": "code", "🌍": "globe", "🎨": "palette", "🎬": "video", "🎧": "headphones",
  "📷": "camera", "🧾": "receipt", "💰": "dollar-sign", "🏠": "home", "❤️": "heart", "🌱": "sprout",
  "☕": "coffee", "🗺️": "map", "🔑": "key", "🧩": "puzzle", "📣": "megaphone",
};

/** The icon name for a stored value: itself if it's a known icon, the mapped icon for a legacy emoji. */
export function pageIconName(value: string | null | undefined): string | null {
  if (!value) return null;
  if (PAGE_ICONS[value]) return value;
  return LEGACY_EMOJI[value] ?? LEGACY_EMOJI[value.replace(/️/g, "")] ?? null;
}

/** The Lucide icon to show for a page; unknown or empty values get the plain page icon. */
export function pageIcon(value: string | null | undefined): LucideIcon {
  const name = pageIconName(value);
  return (name && PAGE_ICONS[name]?.icon) || FileText;
}
