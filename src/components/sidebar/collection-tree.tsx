"use client";

import * as React from "react";
import { toast } from "sonner";
import {
  ChevronRight,
  Copy,
  Download,
  FilePlus,
  Folder,
  FolderOpen,
  FolderPlus,
  Library,
  Loader2,
  Lock,
  MoreHorizontal,
  Pencil,
  Play,
  RotateCcw,
  Settings2,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { MethodBadge } from "@/components/common/method-badge";
import { dialogs } from "@/components/dialogs/dialog-host";
import { downloadJson, slugify } from "@/lib/download";
import { exportCollection } from "@/lib/importers";
import { countRequests, filterTree } from "@/lib/tree";
import type { Collection, FolderItem, TreeItem } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/store/workspace";

type MenuItemSpec = { label: string; icon: React.ReactNode; onSelect: () => void; destructive?: boolean; disabled?: boolean } | "separator";

function MenuItems({ items, kind }: { items: MenuItemSpec[]; kind: "dropdown" | "context" }) {
  const Item = kind === "dropdown" ? DropdownMenuItem : ContextMenuItem;
  const Sep = kind === "dropdown" ? DropdownMenuSeparator : ContextMenuSeparator;
  return (
    <>
      {items.map((it, i) =>
        it === "separator" ? (
          <Sep key={i} />
        ) : (
          <Item key={i} onSelect={it.onSelect} disabled={it.disabled} variant={it.destructive ? "destructive" : "default"}>
            {it.icon}
            {it.label}
          </Item>
        ),
      )}
    </>
  );
}

function RowMenu({ items, children, onOpen }: { items: MenuItemSpec[]; children: React.ReactNode; onOpen?: () => void }) {
  return (
    <ContextMenu onOpenChange={(o) => o && onOpen?.()}>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent className="w-52">
        <MenuItems items={items} kind="context" />
      </ContextMenuContent>
    </ContextMenu>
  );
}

function MoreButton({ items, label, onOpen }: { items: MenuItemSpec[]; label: string; onOpen?: () => void }) {
  return (
    <DropdownMenu onOpenChange={(o) => o && onOpen?.()}>
      <DropdownMenuTrigger asChild>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={label}
          className="shrink-0 text-muted-foreground opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100"
          onClick={(e) => e.stopPropagation()}
        >
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-52">
        <MenuItems items={items} kind="dropdown" />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const DRAG_MIME = "application/x-ferry-item";
type DragPayload = { collectionId: string; itemId: string };
type DropMode = "before" | "inside" | null;

interface TreeContext {
  collection: Collection;
  readOnly: boolean;
  activeRequestId?: string;
  filtering: boolean;
  onOpen: (requestId: string, preview: boolean) => void;
}

function useDropTarget(ctx: TreeContext, target: { id: string | null; kind: "collection" | "folder" | "request"; parentId: string | null; index: number }) {
  const moveItem = useWorkspace((s) => s.moveItem);
  const setExpanded = useWorkspace((s) => s.setExpanded);
  const [mode, setMode] = React.useState<DropMode>(null);
  if (ctx.readOnly) return { mode: null, handlers: {} };
  return {
    mode,
    handlers: {
      onDragOver: (e: React.DragEvent) => {
        if (!e.dataTransfer.types.includes(DRAG_MIME)) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = "move";
        if (target.kind === "request") setMode("before");
        else {
          const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
          setMode(target.kind === "folder" && e.clientY - rect.top < rect.height * 0.3 ? "before" : "inside");
        }
      },
      onDragLeave: () => setMode(null),
      onDrop: (e: React.DragEvent) => {
        const raw = e.dataTransfer.getData(DRAG_MIME);
        setMode(null);
        if (!raw) return;
        e.preventDefault();
        e.stopPropagation();
        const payload = JSON.parse(raw) as DragPayload;
        if (payload.itemId === target.id) return;
        const m = target.kind === "request" ? "before" : mode;
        if (m === "inside" || target.kind === "collection") {
          moveItem(payload.collectionId, payload.itemId, ctx.collection.id, target.kind === "collection" ? null : target.id);
          if (target.id) setExpanded(target.id, true);
        } else {
          moveItem(payload.collectionId, payload.itemId, ctx.collection.id, target.parentId, target.index);
        }
      },
    },
  };
}

/** Styles injected by the context-menu trigger are merged so they don't drop the indent. */
function TreeRow({ depth, children, className, style, ...rest }: React.HTMLAttributes<HTMLDivElement> & { depth: number }) {
  return (
    <div
      role="treeitem"
      aria-selected={false}
      tabIndex={0}
      className={cn(
        "group/row relative flex h-7 cursor-pointer items-center gap-1 rounded-md pr-1 text-[13px] outline-none select-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring/50",
        className,
      )}
      {...rest}
      style={{ ...style, paddingLeft: 6 + depth * 14 }}
    >
      {children}
    </div>
  );
}

function ItemNode({ item, depth, parentId, index, ctx }: { item: TreeItem; depth: number; parentId: string | null; index: number; ctx: TreeContext }) {
  const expanded = useWorkspace((s) => !!s.expanded[item.id]);
  const setExpanded = useWorkspace((s) => s.setExpanded);
  const ws = useWorkspace.getState;
  const drop = useDropTarget(ctx, { id: item.id, kind: item.kind === "folder" ? "folder" : "request", parentId, index });
  const open = item.kind === "folder" && (expanded || ctx.filtering);
  const colId = ctx.collection.id;

  const rename = async () => {
    const name = await dialogs.prompt({ title: `Rename ${item.kind}`, initial: item.name, confirmText: "Rename" });
    if (name) ws().updateItem(colId, item.id, (it) => ({ ...it, name }));
  };
  const remove = async () => {
    const ok = await dialogs.confirm({
      title: `Delete “${item.name}”?`,
      description:
        item.kind === "folder"
          ? `The folder and its ${countRequests((item as FolderItem).items)} request(s) will be deleted.`
          : "This request will be deleted.",
      confirmText: "Delete",
      destructive: true,
    });
    if (ok) ws().deleteItem(colId, item.id);
  };

  const runFolder: MenuItemSpec = { label: "Run folder…", icon: <Play />, onSelect: () => void dialogs.runner(colId, item.id) };
  const menu: MenuItemSpec[] = ctx.readOnly
    ? [
        ...(item.kind === "folder" ? [runFolder, { label: "View folder settings", icon: <Settings2 />, onSelect: () => dialogs.folder(colId, item.id) }] : []),
        { label: "View collection settings", icon: <Settings2 />, onSelect: () => dialogs.collection(colId) },
      ]
    : item.kind === "folder"
      ? [
          runFolder,
          { label: "Add request", icon: <FilePlus />, onSelect: () => ws().newRequestIn(colId, item.id) },
          {
            label: "Add folder",
            icon: <FolderPlus />,
            onSelect: async () => {
              const name = await dialogs.prompt({ title: "New folder", initial: "New Folder", confirmText: "Create" });
              if (name) ws().newFolderIn(colId, item.id, name);
            },
          },
          "separator",
          { label: "Settings & auth", icon: <Settings2 />, onSelect: () => dialogs.folder(colId, item.id) },
          { label: "Rename", icon: <Pencil />, onSelect: rename },
          { label: "Duplicate", icon: <Copy />, onSelect: () => ws().duplicateItem(colId, item.id) },
          "separator",
          { label: "Delete", icon: <Trash2 />, onSelect: remove, destructive: true },
        ]
      : [
          { label: "Open in new tab", icon: <FilePlus />, onSelect: () => ctx.onOpen(item.id, false) },
          { label: "Rename", icon: <Pencil />, onSelect: rename },
          { label: "Duplicate", icon: <Copy />, onSelect: () => ws().duplicateItem(colId, item.id) },
          "separator",
          { label: "Delete", icon: <Trash2 />, onSelect: remove, destructive: true },
        ];

  const dragProps = ctx.readOnly
    ? {}
    : {
        draggable: true,
        onDragStart: (e: React.DragEvent) => {
          e.stopPropagation();
          e.dataTransfer.setData(DRAG_MIME, JSON.stringify({ collectionId: colId, itemId: item.id } satisfies DragPayload));
          e.dataTransfer.effectAllowed = "move";
        },
      };

  if (item.kind === "request") {
    const active = ctx.activeRequestId === item.id;
    return (
      <RowMenu items={menu}>
        <TreeRow
          depth={depth}
          aria-selected={active}
          className={cn(
            active && "bg-sidebar-accent font-medium",
            drop.mode === "before" && "before:absolute before:inset-x-1 before:-top-px before:h-0.5 before:rounded before:bg-primary",
          )}
          onClick={() => ctx.onOpen(item.id, true)}
          onDoubleClick={() => ctx.onOpen(item.id, false)}
          onKeyDown={(e) => e.key === "Enter" && ctx.onOpen(item.id, false)}
          title={item.name}
          {...dragProps}
          {...drop.handlers}
        >
          <span className="w-3.5 shrink-0" />
          <MethodBadge method={item.method} short className="w-9 shrink-0 text-right" />
          <span className="min-w-0 flex-1 truncate">{item.name}</span>
          <MoreButton items={menu} label={`Actions for ${item.name}`} />
        </TreeRow>
      </RowMenu>
    );
  }

  return (
    <div role="group">
      <RowMenu items={menu}>
        <TreeRow
          depth={depth}
          aria-expanded={open}
          className={cn(
            drop.mode === "inside" && "bg-primary/10 ring-1 ring-primary/40",
            drop.mode === "before" && "before:absolute before:inset-x-1 before:-top-px before:h-0.5 before:rounded before:bg-primary",
          )}
          onClick={() => setExpanded(item.id, !expanded)}
          onKeyDown={(e) => {
            if (e.key === "ArrowRight") setExpanded(item.id, true);
            if (e.key === "ArrowLeft") setExpanded(item.id, false);
            if (e.key === "Enter") setExpanded(item.id, !expanded);
          }}
          {...dragProps}
          {...drop.handlers}
        >
          <ChevronRight className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform", open && "rotate-90")} />
          {open ? <FolderOpen className="size-3.5 shrink-0 text-muted-foreground" /> : <Folder className="size-3.5 shrink-0 text-muted-foreground" />}
          <span className="min-w-0 flex-1 truncate">{item.name}</span>
          <MoreButton items={menu} label={`Actions for ${item.name}`} />
        </TreeRow>
      </RowMenu>
      {open && (
        <div>
          {item.items.length === 0 && (
            <div className="py-1 text-xs text-muted-foreground" style={{ paddingLeft: 6 + (depth + 1) * 14 + 18 }}>
              Empty folder
            </div>
          )}
          {item.items.map((child, i) => (
            <ItemNode key={child.id} item={child} depth={depth + 1} parentId={item.id} index={i} ctx={ctx} />
          ))}
        </div>
      )}
    </div>
  );
}

export function CollectionNode({
  collection,
  filter,
  loading,
  onExpand,
}: {
  collection: Collection;
  filter: string;
  loading?: boolean;
  onExpand?: () => void;
}) {
  const expanded = useWorkspace((s) => !!s.expanded[collection.id]);
  const setExpanded = useWorkspace((s) => s.setExpanded);
  const openRequest = useWorkspace((s) => s.openRequest);
  const activeOrigin = useWorkspace((s) => s.tabs.find((t) => t.id === s.activeTabId)?.origin);
  const ws = useWorkspace.getState;
  const readOnly = !!collection.readOnly;
  const filtering = filter.trim().length > 0;
  const items = React.useMemo(() => filterTree(collection.items, filter), [collection.items, filter]);
  const open = expanded || (filtering && items.length > 0);

  const ctx: TreeContext = {
    collection,
    readOnly,
    filtering,
    activeRequestId: activeOrigin?.collectionId === collection.id ? activeOrigin.requestId : undefined,
    onOpen: (requestId, preview) => {
      const findReq = (list: TreeItem[]): TreeItem | undefined => {
        for (const it of list) {
          if (it.id === requestId) return it;
          if (it.kind === "folder") {
            const f = findReq(it.items);
            if (f) return f;
          }
        }
      };
      const req = findReq(collection.items);
      if (req?.kind === "request") openRequest(collection.id, req, { preview });
    },
  };
  const drop = useDropTarget(ctx, { id: null, kind: "collection", parentId: null, index: 0 });
  const library = !!collection.library;
  // an edited library collection is stored in the workspace; an untouched one is served from the defaults
  const customized = useWorkspace((s) => library && s.collections.some((c) => c.id === collection.id));
  const removeItem: MenuItemSpec = library
    ? {
        label: "Reset to default",
        icon: <RotateCcw />,
        destructive: true,
        disabled: !customized,
        onSelect: async () => {
          const ok = await dialogs.confirm({
            title: `Reset “${collection.name}” to default?`,
            description: "All your changes to this AEP library collection (requests, params, folders, settings and variables) will be discarded.",
            confirmText: "Reset",
            destructive: true,
          });
          if (ok) {
            ws().resetLibraryCollection(collection.id);
            toast.success(`“${collection.name}” is back to the default`);
          }
        },
      }
    : {
        label: "Delete",
        icon: <Trash2 />,
        destructive: true,
        onSelect: async () => {
          const ok = await dialogs.confirm({
            title: `Delete “${collection.name}”?`,
            description: `All ${countRequests(collection.items)} request(s) in it will be deleted.`,
            confirmText: "Delete",
            destructive: true,
          });
          if (ok) ws().deleteCollection(collection.id);
        },
      };

  const runCollection: MenuItemSpec = { label: "Run collection…", icon: <Play />, onSelect: () => void dialogs.runner(collection.id) };
  // a library collection that has not loaded yet: load it when its menu opens, then the full menu appears
  const placeholder = readOnly && library;
  const menu: MenuItemSpec[] = placeholder
    ? [{ label: "Loading…", icon: <Loader2 className="animate-spin" />, onSelect: () => undefined, disabled: true }]
    : readOnly
      ? [
          runCollection,
          { label: "View settings", icon: <Settings2 />, onSelect: () => dialogs.collection(collection.id) },
          { label: "Export", icon: <Download />, onSelect: () => downloadJson(exportCollection(collection), `${slugify(collection.name)}.collection.json`) },
        ]
      : [
          runCollection,
          { label: "Add request", icon: <FilePlus />, onSelect: () => ws().newRequestIn(collection.id, null) },
          {
            label: "Add folder",
            icon: <FolderPlus />,
            onSelect: async () => {
              const name = await dialogs.prompt({ title: "New folder", initial: "New Folder", confirmText: "Create" });
              if (name) ws().newFolderIn(collection.id, null, name);
            },
          },
          "separator",
          { label: "Settings, auth & variables", icon: <Settings2 />, onSelect: () => dialogs.collection(collection.id) },
          {
            label: "Rename",
            icon: <Pencil />,
            onSelect: async () => {
              const name = await dialogs.prompt({ title: "Rename collection", initial: collection.name, confirmText: "Rename" });
              if (name) ws().updateCollection(collection.id, { name });
            },
          },
          { label: "Duplicate", icon: <Copy />, onSelect: () => ws().duplicateCollection(collection.id) },
          {
            label: "Export",
            icon: <Download />,
            onSelect: () => {
              downloadJson(exportCollection(collection, { stripSecrets: true }), `${slugify(collection.name)}.collection.json`);
              toast.success("Collection exported (secret variable values removed)");
            },
          },
          "separator",
          removeItem,
        ];

  if (filtering && items.length === 0 && !collection.name.toLowerCase().includes(filter.trim().toLowerCase())) return null;

  return (
    <div role="tree" aria-label={collection.name}>
      <RowMenu items={menu} onOpen={placeholder ? onExpand : undefined}>
        <TreeRow
          depth={0}
          aria-expanded={open}
          className={cn("font-medium", drop.mode && "bg-primary/10 ring-1 ring-primary/40")}
          onClick={() => {
            setExpanded(collection.id, !expanded);
            if (!expanded) onExpand?.();
          }}
          // load a library collection on hover/focus so its menu opens at full size in the right place
          onPointerEnter={placeholder ? onExpand : undefined}
          onFocus={placeholder ? onExpand : undefined}
          {...drop.handlers}
        >
          <ChevronRight className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform", open && "rotate-90")} />
          <Library className={cn("size-3.5 shrink-0", readOnly || library ? "text-primary" : "text-muted-foreground")} />
          <span className="min-w-0 flex-1 truncate">{collection.name}</span>
          {customized && (
            <span
              className="shrink-0 text-[10px] font-normal text-muted-foreground"
              title="You have changed this collection. Reset to default from the ⋯ menu."
            >
              edited
            </span>
          )}
          {readOnly && !library && <Lock className="size-3 shrink-0 text-muted-foreground/70" />}
          <MoreButton items={menu} label={`Actions for ${collection.name}`} onOpen={placeholder ? onExpand : undefined} />
        </TreeRow>
      </RowMenu>
      {open && (
        <div>
          {loading && (
            <div className="flex items-center gap-2 py-1 pl-8 text-xs text-muted-foreground">
              <Loader2 className="size-3 animate-spin" /> Loading…
            </div>
          )}
          {!loading && items.length === 0 && (
            <button
              type="button"
              className="py-1 pl-8 text-left text-xs text-muted-foreground hover:text-foreground"
              onClick={() => !readOnly && ws().newRequestIn(collection.id, null)}
            >
              {readOnly ? "No requests." : "Empty — add a request"}
            </button>
          )}
          {items.map((item, i) => (
            <ItemNode key={item.id} item={item} depth={1} parentId={null} index={i} ctx={ctx} />
          ))}
        </div>
      )}
    </div>
  );
}
