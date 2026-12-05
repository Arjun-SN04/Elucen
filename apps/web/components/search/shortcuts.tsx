"use client";

import { Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { CommandPalette, MOD } from "@/components/search/command-palette";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useCurrentWorkspace } from "@/components/workspace/workspace-context";
import { useCreatePage } from "@/hooks/use-pages";
import { atLeast } from "@/lib/roles";

const SHORTCUTS: [string, string][] = [
  [`${MOD} K`, "Search and commands"],
  ["Alt N", "New page"],
  ["Alt C", "New chat"],
  [`${MOD} B`, "Show or hide the sidebar"],
  ["/", "Insert a block (in a page)"],
  ["@", "Link to a page (in a page)"],
  [`${MOD} Z / ${MOD} Shift Z`, "Undo / redo (in a page)"],
  ["?", "This list"],
];

function typingIn(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
}

/** Global shortcuts for the app, the Cmd/Ctrl+K palette, and a search button for the top bar. */
export function useAppShortcuts() {
  const workspace = useCurrentWorkspace();
  const router = useRouter();
  const createPage = useCreatePage(workspace.id);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const canEdit = atLeast(workspace.role, "editor");

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((o) => !o);
        return;
      }
      if (e.altKey && !mod && e.code === "KeyN" && canEdit) {
        e.preventDefault();
        createPage.mutate({ title: "" }, { onSuccess: (page) => router.push(`/w/${workspace.id}/pages/${page.id}`) });
        return;
      }
      if (e.altKey && !mod && e.code === "KeyC") {
        e.preventDefault();
        router.push(`/w/${workspace.id}/chat`);
        return;
      }
      if (e.key === "?" && !mod && !typingIn(e.target)) {
        e.preventDefault();
        setHelpOpen(true);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canEdit, createPage, router, workspace.id]);

  const searchButton = (
    <>
    <Button variant="ghost" size="icon" className="size-8 sm:hidden" aria-label="Search" onClick={() => setPaletteOpen(true)}>
      <Search className="size-4" />
    </Button>
    <Button
      variant="outline"
      size="sm"
      className="text-muted-foreground hidden h-8 w-56 justify-start gap-2 font-normal sm:flex"
      onClick={() => setPaletteOpen(true)}
    >
      <Search className="size-3.5" />
      <span className="flex-1 text-left">Search…</span>
      <kbd className="bg-muted rounded px-1.5 font-mono text-[10px]">{MOD} K</kbd>
    </Button>
    </>
  );

  const dialogs = (
    <>
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} onShowShortcuts={() => setHelpOpen(true)} />
      <Dialog open={helpOpen} onOpenChange={setHelpOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Keyboard shortcuts</DialogTitle>
            <DialogDescription>Work faster without the mouse.</DialogDescription>
          </DialogHeader>
          <ul className="divide-y rounded-md border">
            {SHORTCUTS.map(([keys, label]) => (
              <li key={label} className="flex items-center justify-between px-3 py-2 text-sm">
                {label}
                <kbd className="bg-muted rounded px-2 py-0.5 font-mono text-xs">{keys}</kbd>
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>
    </>
  );

  return { searchButton, dialogs };
}
