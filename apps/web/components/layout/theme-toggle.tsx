"use client";

import { ThemeToggler } from "@animate-ui/react/primitives/effects/theme-toggler";
import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";

type ThemeChoice = "light" | "dark" | "system";

/** One click switches between light and dark; the new theme wipes across the page (Animate UI ThemeToggler). */
export function ThemeToggle() {
  const { theme, resolvedTheme, setTheme } = useTheme();
  // The server cannot know the theme (it lives in localStorage), so theme-dependent
  // attributes are only rendered after mount to keep hydration consistent.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const isDark = mounted && resolvedTheme === "dark";
  const label = !mounted ? "Toggle theme" : isDark ? "Switch to light theme" : "Switch to dark theme";
  const title = !mounted ? "Toggle theme" : isDark ? "Light theme" : "Dark theme";
  return (
    <ThemeToggler
      theme={(theme as ThemeChoice | undefined) ?? "system"}
      resolvedTheme={isDark ? "dark" : "light"}
      setTheme={setTheme}
      direction="ltr"
    >
      {({ toggleTheme }) => (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={label}
          title={title}
          onClick={() => void toggleTheme(isDark ? "light" : "dark")}
        >
          <Sun className="size-4 scale-100 rotate-0 transition-all duration-500 ease-out dark:scale-0 dark:-rotate-90" />
          <Moon className="absolute size-4 scale-0 rotate-90 transition-all duration-500 ease-out dark:scale-100 dark:rotate-0" />
        </Button>
      )}
    </ThemeToggler>
  );
}
