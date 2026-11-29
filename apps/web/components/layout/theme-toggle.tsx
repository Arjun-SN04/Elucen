"use client";

import { ThemeToggler } from "@animate-ui/react/primitives/effects/theme-toggler";
import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";

import { Button } from "@/components/ui/button";

type ThemeChoice = "light" | "dark" | "system";

/** One click switches between light and dark; the new theme wipes across the page (Animate UI ThemeToggler). */
export function ThemeToggle() {
  const { theme, resolvedTheme, setTheme } = useTheme();
  const isDark = resolvedTheme === "dark";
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
          aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"}
          title={isDark ? "Light theme" : "Dark theme"}
          onClick={() => void toggleTheme(isDark ? "light" : "dark")}
        >
          <Sun className="size-4 scale-100 rotate-0 transition-all duration-500 ease-out dark:scale-0 dark:-rotate-90" />
          <Moon className="absolute size-4 scale-0 rotate-90 transition-all duration-500 ease-out dark:scale-100 dark:rotate-0" />
        </Button>
      )}
    </ThemeToggler>
  );
}
