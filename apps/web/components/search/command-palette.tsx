"use client";

import { useQuery } from "@tanstack/react-query";
import { Command } from "cmdk";
import {
  FilePlus2,
  Home,
  Keyboard,
  Library,
  MessageSquare,
  MessageSquarePlus,
  Moon,
  Search,
  Settings,
  Sparkles,
} from "lucide-react";
import { useTheme } from "next-themes";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

import { PageIcon } from "@/components/pages/page-icon";
import { SourceIcon } from "@/components/sources/source-icon";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useCurrentWorkspace } from "@/components/workspace/workspace-context";
import { useCreatePage } from "@/hooks/use-pages";
import { api, unwrap } from "@/lib/api";
import { asLocator, locationLabel } from "@/lib/locator";
import { atLeast } from "@/lib/roles";
import { useRecentsStore } from "@/stores/recents-store";

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
export const MOD = isMac ? "⌘" : "Ctrl";
// A stable empty list: a new [] in a store selector would re-render forever.
const NO_RECENTS: never[] = [];

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

function Item({ onSelect, icon, children, hint, value }: { onSelect: () => void; icon: ReactNode; children: ReactNode; hint?: string; value: string }) {
  return (
    <Command.Item
      value={value}
      onSelect={onSelect}
      className="data-[selected=true]:bg-muted flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm"
    >
      <span className="text-muted-foreground grid size-5 shrink-0 place-items-center">{icon}</span>
      <span className="min-w-0 flex-1">{children}</span>
      {hint && <kbd className="text-muted-foreground font-mono text-[11px]">{hint}</kbd>}
    </Command.Item>
  );
}

const group = "text-muted-foreground px-1 [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium";

/** Ctrl/Cmd+K: search pages, sources, passages and chats, or run a command. */
export function CommandPalette({
  open,
  onOpenChange,
  onShowShortcuts,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onShowShortcuts: () => void;
}) {
  const workspace = useCurrentWorkspace();
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();
  const createPage = useCreatePage(workspace.id);
  const recents = useRecentsStore((s) => s.byWorkspace[workspace.id]) ?? NO_RECENTS;
  const [query, setQuery] = useState("");
  const q = useDebounced(query.trim(), 200);
  const base = `/w/${workspace.id}`;
  const canEdit = atLeast(workspace.role, "editor");

  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  const results = useQuery({
    queryKey: ["workspaces", workspace.id, "search", q],
    enabled: open && q.length > 0,
    placeholderData: (prev) => prev,
    queryFn: async () =>
      unwrap(
        await api.GET("/v1/workspaces/{workspace_id}/search", {
          params: { path: { workspace_id: workspace.id }, query: { q, limit: 6 } },
        }),
      ),
  });

  function go(href: string) {
    onOpenChange(false);
    router.push(href);
  }

  const data = q ? results.data : undefined;
  const nothing =
    data && !data.pages.length && !data.sources.length && !data.passages.length && !data.conversations.length;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="top-[18%] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-xl" showCloseButton={false}>
        <DialogTitle className="sr-only">Search</DialogTitle>
        <Command shouldFilter={false} loop className="flex flex-col">
          <div className="flex items-center gap-2 border-b px-4">
            <Search className="text-muted-foreground size-4 shrink-0" />
            <Command.Input
              value={query}
              onValueChange={setQuery}
              autoFocus
              placeholder="Search pages, sources and chats…"
              className="placeholder:text-muted-foreground h-12 w-full bg-transparent text-[15px] outline-none"
            />
            {results.isFetching && q && <span className="bg-muted-foreground/60 size-1.5 animate-pulse rounded-full" />}
          </div>
          <Command.List className="max-h-[26rem] overflow-y-auto p-1.5">
            {q && nothing && <Command.Empty className="text-muted-foreground px-3 py-6 text-center text-sm">No results.</Command.Empty>}

            {q && (
              <Command.Group heading="Ask" className={group}>
                <Item value={`ask-${q}`} icon={<Sparkles className="size-4 text-amber-500" />} onSelect={() => go(`${base}/chat?q=${encodeURIComponent(q)}`)}>
                  Ask Elucen: <span className="font-medium">{q}</span>
                </Item>
              </Command.Group>
            )}

            {data && data.pages.length > 0 && (
              <Command.Group heading="Pages" className={group}>
                {data.pages.map((p) => (
                  <Item key={p.id} value={`page-${p.id}`} icon={<PageIcon icon={p.icon} className="text-base" />} onSelect={() => go(`${base}/pages/${p.id}`)}>
                    <span className="block truncate font-medium">{p.title || "Untitled"}</span>
                    {p.snippet && <span className="text-muted-foreground block truncate text-xs">{p.snippet}</span>}
                  </Item>
                ))}
              </Command.Group>
            )}

            {data && data.passages.length > 0 && (
              <Command.Group heading="In your sources" className={group}>
                {data.passages.map((p) => (
                  <Item key={p.chunk_id} value={`passage-${p.chunk_id}`} icon={<SourceIcon type={p.source_type} />} onSelect={() => go(`${base}/sources/${p.source_id}`)}>
                    <span className="block truncate text-xs font-medium">
                      {p.source_title}
                      {locationLabel(asLocator(p.locator)) && <span className="text-muted-foreground font-normal"> · {locationLabel(asLocator(p.locator))}</span>}
                    </span>
                    <span className="text-muted-foreground line-clamp-2 text-xs">{p.snippet}</span>
                  </Item>
                ))}
              </Command.Group>
            )}

            {data && data.sources.length > 0 && (
              <Command.Group heading="Sources" className={group}>
                {data.sources.map((s) => (
                  <Item key={s.id} value={`source-${s.id}`} icon={<SourceIcon type={s.type} />} onSelect={() => go(`${base}/sources/${s.id}`)}>
                    <span className="block truncate">{s.title}</span>
                  </Item>
                ))}
              </Command.Group>
            )}

            {data && data.conversations.length > 0 && (
              <Command.Group heading="Chats" className={group}>
                {data.conversations.map((c) => (
                  <Item key={c.id} value={`chat-${c.id}`} icon={<MessageSquare className="size-4" />} onSelect={() => go(`${base}/chat/${c.id}`)}>
                    <span className="block truncate">{c.title}</span>
                  </Item>
                ))}
              </Command.Group>
            )}

            {!q && recents.length > 0 && (
              <Command.Group heading="Recent" className={group}>
                {recents.map((r) => (
                  <Item
                    key={`${r.type}-${r.id}`}
                    value={`recent-${r.type}-${r.id}`}
                    icon={
                      r.type === "page" ? (
                        <PageIcon icon={r.icon} className="text-base" />
                      ) : r.type === "source" ? (
                        <SourceIcon type={r.icon ?? "txt"} />
                      ) : (
                        <MessageSquare className="size-4" />
                      )
                    }
                    onSelect={() => go(r.type === "page" ? `${base}/pages/${r.id}` : r.type === "source" ? `${base}/sources/${r.id}` : `${base}/chat/${r.id}`)}
                  >
                    <span className="block truncate">{r.title || "Untitled"}</span>
                  </Item>
                ))}
              </Command.Group>
            )}

            {!q && (
              <Command.Group heading="Commands" className={group}>
                {canEdit && (
                  <Item
                    value="new-page"
                    icon={<FilePlus2 className="size-4" />}
                    hint="Alt N"
                    onSelect={() =>
                      createPage.mutate({ title: "" }, { onSuccess: (page) => go(`${base}/pages/${page.id}`) })
                    }
                  >
                    New page
                  </Item>
                )}
                <Item value="new-chat" icon={<MessageSquarePlus className="size-4" />} hint="Alt C" onSelect={() => go(`${base}/chat`)}>
                  New chat
                </Item>
                <Item value="home" icon={<Home className="size-4" />} onSelect={() => go(base)}>
                  Go to home
                </Item>
                <Item value="sources" icon={<Library className="size-4" />} onSelect={() => go(`${base}/sources`)}>
                  Go to sources
                </Item>
                <Item value="settings" icon={<Settings className="size-4" />} onSelect={() => go(`${base}/settings`)}>
                  Workspace settings
                </Item>
                <Item
                  value="theme"
                  icon={<Moon className="size-4" />}
                  onSelect={() => {
                    setTheme(resolvedTheme === "dark" ? "light" : "dark");
                    onOpenChange(false);
                  }}
                >
                  Switch to {resolvedTheme === "dark" ? "light" : "dark"} theme
                </Item>
                <Item
                  value="shortcuts"
                  icon={<Keyboard className="size-4" />}
                  hint="?"
                  onSelect={() => {
                    onOpenChange(false);
                    onShowShortcuts();
                  }}
                >
                  Keyboard shortcuts
                </Item>
              </Command.Group>
            )}
          </Command.List>
          <div className="text-muted-foreground flex gap-4 border-t px-4 py-2 text-[11px]">
            <span>↑↓ to move</span>
            <span>↵ to open</span>
            <span>Esc to close</span>
          </div>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
