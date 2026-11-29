import {
  Atom,
  BookOpen,
  Brain,
  Briefcase,
  Building2,
  Camera,
  Code,
  Coffee,
  Compass,
  FlaskConical,
  Globe,
  GraduationCap,
  Heart,
  Landmark,
  Leaf,
  Library,
  Lightbulb,
  Music,
  Palette,
  Rocket,
  Scale,
  Sparkles,
  Target,
  Zap,
  type LucideIcon,
} from "lucide-react";

/**
 * Workspace icons are Lucide icon names stored in `workspace.icon`. Anything else (for example
 * an emoji saved before icons were introduced) falls back to the workspace's initial.
 */
export const WORKSPACE_ICONS: Record<string, { icon: LucideIcon; label: string }> = {
  sparkles: { icon: Sparkles, label: "Sparkles" },
  rocket: { icon: Rocket, label: "Rocket" },
  brain: { icon: Brain, label: "Brain" },
  lightbulb: { icon: Lightbulb, label: "Light bulb" },
  "book-open": { icon: BookOpen, label: "Book" },
  library: { icon: Library, label: "Library" },
  "graduation-cap": { icon: GraduationCap, label: "Graduation cap" },
  "flask-conical": { icon: FlaskConical, label: "Lab flask" },
  atom: { icon: Atom, label: "Atom" },
  code: { icon: Code, label: "Code" },
  briefcase: { icon: Briefcase, label: "Briefcase" },
  "building-2": { icon: Building2, label: "Building" },
  landmark: { icon: Landmark, label: "Landmark" },
  scale: { icon: Scale, label: "Scales" },
  target: { icon: Target, label: "Target" },
  compass: { icon: Compass, label: "Compass" },
  globe: { icon: Globe, label: "Globe" },
  leaf: { icon: Leaf, label: "Leaf" },
  palette: { icon: Palette, label: "Palette" },
  camera: { icon: Camera, label: "Camera" },
  music: { icon: Music, label: "Music" },
  heart: { icon: Heart, label: "Heart" },
  coffee: { icon: Coffee, label: "Coffee" },
  zap: { icon: Zap, label: "Lightning" },
};

export function workspaceIcon(name: string | null | undefined): LucideIcon | null {
  return (name && WORKSPACE_ICONS[name]?.icon) || null;
}
