"use client";

import {
  ChevronRight,
  FilePlus2,
  LayoutTemplate,
  MoreHorizontal,
  Plus,
  Star,
  Table2,
  Trash2,
  Undo2,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useMemo, useState, type DragEvent } from "react";
import { toast } from "sonner";

import { NewDatabaseDialog } from "@/components/database/new-database-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import { useCurrentWorkspace } from "@/components/workspace/workspace-context";
import {
  buildTree,
  useCreatePage,
  useDeletePageForever,
  useFavorites,
  useMovePage,
  usePages,
  useRestorePage,
  useToggleFavorite,
  useTrash,
  useTrashPage,
  type PageNode,
} from "@/hooks/use-pages";
import { useReadySources } from "@/hooks/use-sources";
import { SourceIcon } from "@/components/sources/source-icon";
import { PageIcon } from "@/components/pages/page-icon";
import { atLeast } from "@/lib/roles";
import { PAGE_TEMPLATES } from "@/lib/page-templates";
import { cn } from "@/lib/utils";

type DropSpot = { id: string; where: "before" | "after" | "inside" } | null;

/** Pages in the sidebar: favourites, the page tree (drag to reorder or nest), templates and trash. */
export function SidebarPages() {
  const workspace = useCurrentWorkspace();
  const router = useRouter();
  const pathname = usePathname();
  const canEdit = atLeast(workspace.role, "editor");
  const pages = usePages(workspace.id);
  const favorites = useFavorites(workspace.id);
  const create = useCreatePage(workspace.id);
  const move = useMovePage(workspace.id);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [dragging, setDragging] = useState<string | null>(null);
  const [drop, setDrop] = useState<DropSpot>(null);
  const [trashOpen, setTrashOpen] = useState(false);
  const [databaseFor, setDatabaseFor] = useState<{ parentId: string | null } | null>(null);
  const tree = useMemo(() => buildTree(pages.data ?? []), [pages.data]);
  const byId = useMemo(() => new Map((pages.data ?? []).map((p) => [p.id, p])), [pages.data]);
  const activeId = pathname.match(/\/pages\/([^/]+)/)?.[1];
  const favPages = (favorites.data ?? []).filter((f) => f.target_type === "page" && byId.has(f.target_id));
  const readySources = useReadySources(workspace.id);
  const sourceById = useMemo(() => new Map((readySources.data ?? []).map((s) => [s.id, s])), [readySources.data]);
  const favSources = (favorites.data ?? []).filter((f) => f.target_type === "source" && sourceById.has(f.target_id));

  async function newPage(parentId: string | null, template?: (typeof PAGE_TEMPLATES)[number]) {
    try {
      const page = await create.mutateAsync({
        parent_id: parentId,
        title: template?.title ?? "",
        icon: template?.iconName ?? null,
        doc: template?.doc ?? null,
      });
      if (parentId) setExpanded((s) => new Set(s).add(parentId));
      router.push(`/w/${workspace.id}/pages/${page.id}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Couldn't create the page.");
    }
  }

  function siblingsOf(parentId: string | null): PageNode[] {
    if (!parentId) return tree;
    const find = (nodes: PageNode[]): PageNode[] | null => {
      for (const n of nodes) {
        if (n.id === parentId) return n.children;
        const found = find(n.children);
        if (found) return found;
      }
      return null;
    };
    return find(tree) ?? [];
  }

  function isInside(childId: string, ancestorId: string): boolean {
    let current = byId.get(childId);
    while (current?.parent_id) {
      if (current.parent_id === ancestorId) return true;
      current = byId.get(current.parent_id);
    }
    return false;
  }

  function onDrop(target: PageNode, where: "before" | "after" | "inside") {
    const id = dragging;
    setDragging(null);
    setDrop(null);
    if (!id || id === target.id || isInside(target.id, id)) return;
    if (where === "inside") {
      move.mutate({ pageId: id, parent_id: target.id });
      setExpanded((s) => new Set(s).add(target.id));
      return;
    }
    const siblings = siblingsOf(target.parent_id).filter((s) => s.id !== id);
    const index = siblings.findIndex((s) => s.id === target.id);
    const above = where === "before" ? siblings[index - 1] : target;
    const below = where === "before" ? target : siblings[index + 1];
    move.mutate({ pageId: id, parent_id: target.parent_id, after_id: above?.id ?? null, before_id: below?.id ?? null });
  }

  function renderNode(node: PageNode, depth: number) {
    const open = expanded.has(node.id);
    const spot = drop?.id === node.id ? drop.where : null;
    return (
      <li key={node.id} className="min-w-0" role="treeitem" aria-expanded={node.children.length ? open : undefined} aria-selected={activeId === node.id}>
        <div
          draggable={canEdit}
          onDragStart={(e) => {
            setDragging(node.id);
            e.dataTransfer.effectAllowed = "move";
          }}
          onDragEnd={() => {
            setDragging(null);
            setDrop(null);
          }}
          onDragOver={(e: DragEvent) => {
            if (!dragging || dragging === node.id) return;
            e.preventDefault();
            const rect = e.currentTarget.getBoundingClientRect();
            const y = (e.clientY - rect.top) / rect.height;
            // Only rows go inside a database.
            const inside = node.kind === "database" ? (y < 0.5 ? "before" : "after") : "inside";
            setDrop({ id: node.id, where: y < 0.28 ? "before" : y > 0.72 ? "after" : inside });
          }}
          onDragLeave={() => setDrop((d) => (d?.id === node.id ? null : d))}
          onDrop={(e) => {
            e.preventDefault();
            if (spot) onDrop(node, spot);
          }}
          className={cn(
            "group/row hover:bg-sidebar-accent relative flex h-7 items-center rounded-md pr-1 text-sm",
            activeId === node.id && "bg-sidebar-accent font-medium",
            spot === "inside" && "ring-ring bg-sidebar-accent ring-1",
            dragging === node.id && "opacity-40",
          )}
          style={{ paddingLeft: 4 + depth * 14 }}
        >
          {spot === "before" && <span className="bg-ring absolute inset-x-1 top-0 h-0.5 rounded" aria-hidden />}
          {spot === "after" && <span className="bg-ring absolute inset-x-1 bottom-0 h-0.5 rounded" aria-hidden />}
          <button
            type="button"
            onClick={() =>
              setExpanded((s) => {
                const next = new Set(s);
                if (next.has(node.id)) next.delete(node.id);
                else next.add(node.id);
                return next;
              })
            }
            className="text-muted-foreground hover:bg-sidebar-border/60 grid size-5 shrink-0 place-items-center rounded"
            aria-label={open ? "Collapse" : "Expand"}
          >
            <ChevronRight className={cn("size-3.5 transition-transform", open && "rotate-90", !node.children.length && "opacity-30")} />
          </button>
          <Link href={`/w/${workspace.id}/pages/${node.id}`} className="flex min-w-0 flex-1 items-center gap-1.5 px-1">
            <PageIcon icon={node.icon} />
            <span className="truncate">{node.title || "Untitled"}</span>
          </Link>
          {canEdit && (
            <span className="flex opacity-0 transition-opacity group-hover/row:opacity-100 focus-within:opacity-100">
              <PageRowMenu workspaceId={workspace.id} node={node} onNewDatabase={() => setDatabaseFor({ parentId: node.id })} />
              {node.kind !== "database" && (
                <button
                  type="button"
                  onClick={() => void newPage(node.id)}
                  className="text-muted-foreground hover:bg-sidebar-border/60 grid size-5 place-items-center rounded"
                  aria-label={`Add a page inside ${node.title || "Untitled"}`}
                >
                  <Plus className="size-3.5" />
                </button>
              )}
            </span>
          )}
        </div>
        {open && node.children.length > 0 && <ul role="group">{node.children.map((c) => renderNode(c, depth + 1))}</ul>}
        {open && node.children.length === 0 && (
          <p className="text-muted-foreground py-1 text-xs" style={{ paddingLeft: 30 + depth * 14 }}>
            No pages inside
          </p>
        )}
      </li>
    );
  }

  return (
    <>
      {favPages.length + favSources.length > 0 && (
        <SidebarGroup className="group-data-[collapsible=icon]:hidden">
          <SidebarGroupLabel>Favourites</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {favPages.map((f) => {
                const p = byId.get(f.target_id)!;
                return (
                  <SidebarMenuItem key={f.target_id}>
                    <Link
                      href={`/w/${workspace.id}/pages/${p.id}`}
                      className={cn(
                        "hover:bg-sidebar-accent flex h-7 items-center gap-1.5 rounded-md px-2 text-sm",
                        activeId === p.id && "bg-sidebar-accent font-medium",
                      )}
                    >
                      <PageIcon icon={p.icon} />
                      <span className="truncate">{p.title || "Untitled"}</span>
                    </Link>
                  </SidebarMenuItem>
                );
              })}
              {favSources.map((f) => {
                const src = sourceById.get(f.target_id)!;
                return (
                  <SidebarMenuItem key={f.target_id}>
                    <Link
                      href={`/w/${workspace.id}/sources/${src.id}`}
                      className={cn(
                        "hover:bg-sidebar-accent flex h-7 items-center gap-1.5 rounded-md px-2 text-sm",
                        pathname.endsWith(src.id) && "bg-sidebar-accent font-medium",
                      )}
                    >
                      <SourceIcon type={src.type} className="size-3.5" />
                      <span className="truncate">{src.title}</span>
                    </Link>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      )}

      <SidebarGroup className="group-data-[collapsible=icon]:hidden">
        <SidebarGroupLabel>Pages</SidebarGroupLabel>
        {canEdit && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <SidebarGroupAction aria-label="New page" title="New page">
                <Plus />
              </SidebarGroupAction>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" side="right" className="w-64">
              <DropdownMenuItem onSelect={() => void newPage(null)}>
                <FilePlus2 className="size-4" /> Blank page
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setDatabaseFor({ parentId: null })}>
                <Table2 className="size-4" /> Database
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-muted-foreground flex items-center gap-1.5 text-xs font-medium">
                <LayoutTemplate className="size-3.5" /> Templates
              </DropdownMenuLabel>
              {PAGE_TEMPLATES.map((t) => (
                <DropdownMenuItem key={t.id} onSelect={() => void newPage(null, t)} className="items-start">
                  <t.icon className="text-muted-foreground mt-0.5 size-4" strokeWidth={1.75} />
                  <span>
                    <span className="block">{t.title}</span>
                    <span className="text-muted-foreground block text-xs">{t.description}</span>
                  </span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        <SidebarGroupContent>
          {pages.isPending ? null : tree.length === 0 ? (
            <button
              type="button"
              disabled={!canEdit}
              onClick={() => void newPage(null)}
              className="text-muted-foreground hover:bg-sidebar-accent flex h-7 w-full items-center gap-1.5 rounded-md px-2 text-sm"
            >
              <Plus className="size-3.5" /> {canEdit ? "Add a page" : "No pages yet"}
            </button>
          ) : (
            <ul role="tree" aria-label="Pages" className="grid grid-cols-[minmax(0,1fr)] gap-px">
              {tree.map((n) => renderNode(n, 0))}
            </ul>
          )}
          <button
            type="button"
            onClick={() => setTrashOpen(true)}
            className="text-muted-foreground hover:bg-sidebar-accent mt-1 flex h-7 w-full items-center gap-1.5 rounded-md px-2 text-sm"
          >
            <Trash2 className="size-3.5" /> Trash
          </button>
        </SidebarGroupContent>
      </SidebarGroup>

      <TrashDialog open={trashOpen} onOpenChange={setTrashOpen} canEdit={canEdit} />
      <NewDatabaseDialog
        workspaceId={workspace.id}
        parentId={databaseFor?.parentId ?? null}
        open={databaseFor !== null}
        onOpenChange={(open) => {
          if (open) return;
          if (databaseFor?.parentId) setExpanded((s) => new Set(s).add(databaseFor.parentId!));
          setDatabaseFor(null);
        }}
      />
    </>
  );
}

function PageRowMenu({ workspaceId, node, onNewDatabase }: { workspaceId: string; node: PageNode; onNewDatabase: () => void }) {
  const router = useRouter();
  const pathname = usePathname();
  const trash = useTrashPage(workspaceId);
  const favorites = useFavorites(workspaceId);
  const toggle = useToggleFavorite(workspaceId);
  const isFav = (favorites.data ?? []).some((f) => f.target_id === node.id);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="text-muted-foreground hover:bg-sidebar-border/60 grid size-5 place-items-center rounded"
          aria-label={`Actions for ${node.title || "Untitled"}`}
        >
          <MoreHorizontal className="size-3.5" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="right">
        <DropdownMenuItem onSelect={() => toggle.mutate({ type: "page", id: node.id, on: !isFav })}>
          <Star className="size-4" /> {isFav ? "Remove from favourites" : "Add to favourites"}
        </DropdownMenuItem>
        {node.kind === "page" && (
          <DropdownMenuItem onSelect={onNewDatabase}>
            <Table2 className="size-4" /> Add a database inside
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          variant="destructive"
          onSelect={() =>
            trash.mutate(node.id, {
              onSuccess: () => {
                toast.success("Moved to trash");
                if (pathname.includes(node.id)) router.push(`/w/${workspaceId}`);
              },
              onError: (error) => toast.error(error.message),
            })
          }
        >
          <Trash2 className="size-4" /> Move to trash
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function TrashDialog({ open, onOpenChange, canEdit }: { open: boolean; onOpenChange: (open: boolean) => void; canEdit: boolean }) {
  const workspace = useCurrentWorkspace();
  const trash = useTrash(workspace.id, open);
  const restore = useRestorePage(workspace.id);
  const remove = useDeletePageForever(workspace.id);
  const items = trash.data ?? [];
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Trash</DialogTitle>
          <DialogDescription>Restore pages, or delete them forever.</DialogDescription>
        </DialogHeader>
        {items.length === 0 ? (
          <p className="text-muted-foreground py-6 text-center text-sm">{trash.isPending ? "Loading…" : "The trash is empty."}</p>
        ) : (
          <ul className="max-h-80 divide-y overflow-y-auto rounded-md border">
            {items.map((p) => (
              <li key={p.id} className="flex items-center gap-2 px-3 py-2 text-sm">
                <PageIcon icon={p.icon} />
                <span className="min-w-0 flex-1 truncate">{p.title || "Untitled"}</span>
                {canEdit && (
                  <>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7"
                      onClick={() => restore.mutate(p.id, { onSuccess: () => toast.success("Restored") })}
                    >
                      <Undo2 className="size-3.5" /> Restore
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-destructive h-7"
                      onClick={() => {
                        if (window.confirm(`Delete "${p.title || "Untitled"}" and its sub-pages forever?`)) remove.mutate(p.id);
                      }}
                    >
                      Delete
                    </Button>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
