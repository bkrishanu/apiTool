"use client";

import * as React from "react";
import { toast } from "sonner";
import {
  CheckCircle2,
  ChevronRight,
  Circle,
  Copy,
  Download,
  ExternalLink,
  FolderPlus,
  Globe,
  History,
  Layers,
  Library,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EnvColorDot, EnvColorSwatches } from "@/components/common/env-color";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { MethodBadge } from "@/components/common/method-badge";
import { dialogs } from "@/components/dialogs/dialog-host";
import { CollectionNode } from "./collection-tree";
import { downloadJson, slugify } from "@/lib/download";
import { exportEnvironment } from "@/lib/importers";
import { cloneRequest } from "@/lib/tree";
import { cn } from "@/lib/utils";
import { useRuntime } from "@/store/runtime";
import { useWorkspace, type SidebarView } from "@/store/workspace";

function SectionTitle({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex h-7 items-center justify-between px-2 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
      <span>{children}</span>
      {action}
    </div>
  );
}

function CollectionsPanel({ filter }: { filter: string }) {
  const allCollections = useWorkspace((s) => s.collections);
  // edited AEP library collections live in the workspace but are shown in the library section
  const collections = React.useMemo(() => allCollections.filter((c) => !c.library), [allCollections]);
  const libraryCopies = React.useMemo(() => new Map(allCollections.filter((c) => c.library).map((c) => [c.id, c])), [allCollections]);
  const createCollection = useWorkspace((s) => s.createCollection);
  const aepIndex = useRuntime((s) => s.aepIndex);
  const aepIndexError = useRuntime((s) => s.aepIndexError);
  const aepCollections = useRuntime((s) => s.aepCollections);
  const aepLoading = useRuntime((s) => s.aepLoading);
  const loadAepIndex = useRuntime((s) => s.loadAepIndex);
  const loadAepCollection = useRuntime((s) => s.loadAepCollection);
  const expanded = useWorkspace((s) => s.expanded);
  const setExpanded = useWorkspace((s) => s.setExpanded);
  const libraryOpen = expanded["aep-library"] ?? true;

  React.useEffect(() => {
    void loadAepIndex();
  }, [loadAepIndex]);

  // load expanded template collections (e.g. after reload) and all of them when searching
  React.useEffect(() => {
    if (!aepIndex) return;
    for (const c of aepIndex.collections) if (expanded[c.id] || filter.trim()) void loadAepCollection(c.id);
  }, [aepIndex, expanded, filter, loadAepCollection]);

  const newCollection = async () => {
    const name = await dialogs.prompt({ title: "New collection", label: "Name", initial: "My Collection", confirmText: "Create" });
    if (name) createCollection(name);
  };

  return (
    <div className="flex flex-col gap-3 pb-4">
      <section>
        <SectionTitle
          action={
            <Tooltip>
              <TooltipTrigger asChild>
                <Button size="icon-xs" variant="ghost" aria-label="New collection" onClick={newCollection}>
                  <FolderPlus />
                </Button>
              </TooltipTrigger>
              <TooltipContent>New collection</TooltipContent>
            </Tooltip>
          }
        >
          My collections
        </SectionTitle>
        {collections.length === 0 ? (
          <div className="mx-2 rounded-md border border-dashed p-3 text-center text-xs text-muted-foreground">
            <p>Create a collection to save requests, or import one. The AEP library below is yours to edit too.</p>
            <div className="mt-2 flex justify-center gap-1.5">
              <Button size="xs" variant="outline" onClick={newCollection}>
                <Plus /> New
              </Button>
              <Button size="xs" variant="outline" onClick={() => dialogs.import()}>
                <Upload /> Import
              </Button>
            </div>
          </div>
        ) : (
          <div className="px-1">
            {collections.map((c) => (
              <CollectionNode key={c.id} collection={c} filter={filter} />
            ))}
          </div>
        )}
      </section>

      <section>
        <SectionTitle>
          <button
            type="button"
            className="flex items-center gap-1 uppercase hover:text-foreground"
            onClick={() => setExpanded("aep-library", !libraryOpen)}
            aria-expanded={libraryOpen}
          >
            <ChevronRight className={cn("size-3 transition-transform", libraryOpen && "rotate-90")} />
            AEP API library
          </button>
        </SectionTitle>
        {libraryOpen && (
          <div className="px-1">
            {aepIndexError && <p className="px-2 text-xs text-destructive">Could not load the AEP library ({aepIndexError}).</p>}
            {!aepIndex && !aepIndexError && <p className="px-2 text-xs text-muted-foreground">Loading…</p>}
            {aepIndex?.collections.map((entry) => {
              const loaded = libraryCopies.get(entry.id) ?? aepCollections[entry.id];
              if (loaded) return <CollectionNode key={entry.id} collection={loaded} filter={filter} loading={aepLoading[entry.id]} />;
              if (filter.trim() && !entry.name.toLowerCase().includes(filter.trim().toLowerCase())) return null;
              return (
                <CollectionNode
                  key={entry.id}
                  collection={{
                    id: entry.id,
                    name: entry.name,
                    description: entry.description,
                    auth: { type: "none" },
                    headers: [],
                    variables: [],
                    items: [],
                    // placeholder until the collection loads (then it is editable like the rest of the library)
                    readOnly: true,
                    library: true,
                    createdAt: 0,
                    updatedAt: 0,
                  }}
                  filter=""
                  loading
                  onExpand={() => void loadAepCollection(entry.id)}
                />
              );
            })}
            {aepIndex && (
              <a
                href="https://developer.adobe.com/experience-platform-apis/"
                target="_blank"
                rel="noreferrer noopener"
                className="mt-1 flex items-center gap-1 px-2 text-[11px] text-muted-foreground hover:text-primary"
              >
                Source: Adobe Experience Platform API reference <ExternalLink className="size-3" />
              </a>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

function EnvironmentsPanel({ filter }: { filter: string }) {
  const environments = useWorkspace((s) => s.environments);
  const activeId = useWorkspace((s) => s.activeEnvironmentId);
  const globals = useWorkspace((s) => s.globals);
  const ws = useWorkspace.getState;
  const f = filter.trim().toLowerCase();
  const list = f ? environments.filter((e) => e.name.toLowerCase().includes(f) || e.variables.some((v) => v.key.toLowerCase().includes(f))) : environments;

  return (
    <div className="flex flex-col gap-3 pb-4">
      <section>
        <SectionTitle
          action={
            <Tooltip>
              <TooltipTrigger asChild>
                <Button size="icon-xs" variant="ghost" aria-label="New environment" onClick={() => dialogs.newEnvironment()}>
                  <Plus />
                </Button>
              </TooltipTrigger>
              <TooltipContent>New environment (blank, AEP template or import)</TooltipContent>
            </Tooltip>
          }
        >
          Environments
        </SectionTitle>
        <div className="flex flex-col px-1">
          {list.length === 0 &&
            (f ? (
              <p className="px-2 py-2 text-xs text-muted-foreground">No environments match.</p>
            ) : (
              <div className="mx-1 rounded-md border border-dashed p-3 text-center text-xs text-muted-foreground">
                <p>No environments yet.</p>
                <Button size="xs" variant="outline" className="mt-2" onClick={() => dialogs.newEnvironment()}>
                  <Plus /> New environment
                </Button>
              </div>
            ))}
          {list.map((env) => {
            const active = env.id === activeId;
            return (
              <div
                key={env.id}
                className={cn("group/row flex h-8 items-center gap-1.5 rounded-md px-2 text-[13px] hover:bg-sidebar-accent", active && "bg-sidebar-accent")}
              >
                <button
                  type="button"
                  aria-label={active ? `Deactivate ${env.name}` : `Activate ${env.name}`}
                  onClick={() => ws().setActiveEnvironment(active ? null : env.id)}
                  className="shrink-0"
                >
                  {active ? <CheckCircle2 className="size-4 text-primary" /> : <Circle className="size-4 text-muted-foreground/60 hover:text-primary" />}
                </button>
                <button type="button" className="flex min-w-0 flex-1 items-center gap-1.5 text-left" onClick={() => dialogs.environment(env.id)}>
                  {env.color && <EnvColorDot color={env.color} />}
                  <span className="truncate">{env.name}</span>
                </button>
                <span className="text-[11px] text-muted-foreground tabular-nums">{env.variables.length}</span>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      aria-label={`Actions for ${env.name}`}
                      className="text-muted-foreground opacity-0 group-hover/row:opacity-100 data-[state=open]:opacity-100"
                    >
                      <MoreHorizontal />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start">
                    <DropdownMenuItem onSelect={() => dialogs.environment(env.id)}>
                      <Pencil /> Edit variables
                    </DropdownMenuItem>
                    <DropdownMenuSub>
                      <DropdownMenuSubTrigger>
                        <EnvColorDot color={env.color} className="mx-0.5" /> Colour
                      </DropdownMenuSubTrigger>
                      <DropdownMenuSubContent className="p-2">
                        <EnvColorSwatches value={env.color} onChange={(color) => ws().updateEnvironment(env.id, { color })} />
                      </DropdownMenuSubContent>
                    </DropdownMenuSub>
                    <DropdownMenuItem onSelect={() => ws().duplicateEnvironment(env.id)}>
                      <Copy /> Duplicate
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => downloadJson(exportEnvironment(env, { stripSecrets: true }), `${slugify(env.name)}.environment.json`)}>
                      <Download /> Export (no secrets)
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      variant="destructive"
                      onSelect={async () => {
                        if (await dialogs.confirm({ title: `Delete “${env.name}”?`, confirmText: "Delete", destructive: true })) ws().deleteEnvironment(env.id);
                      }}
                    >
                      <Trash2 /> Delete
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            );
          })}
        </div>
      </section>
      <section>
        <SectionTitle>Globals</SectionTitle>
        <button
          type="button"
          onClick={() => dialogs.environment("globals")}
          className="mx-1 flex h-8 w-[calc(100%-0.5rem)] items-center gap-1.5 rounded-md px-2 text-[13px] hover:bg-sidebar-accent"
        >
          <Globe className="size-4 text-muted-foreground" />
          <span className="flex-1 text-left">Global variables</span>
          <span className="text-[11px] text-muted-foreground tabular-nums">{globals.length}</span>
        </button>
      </section>
      <p className="px-3 text-[11px] leading-relaxed text-muted-foreground">
        Precedence:{" "}
        <span className="var-token font-medium" data-state="environment">
          environment
        </span>{" "}
        →{" "}
        <span className="var-token font-medium" data-state="collection">
          collection
        </span>{" "}
        →{" "}
        <span className="var-token font-medium" data-state="global">
          globals
        </span>
        . Variables are highlighted in their scope&apos;s colour. Use <code className="font-mono">{"{{NAME}}"}</code> in URLs, params, headers, auth and bodies.
      </p>
    </div>
  );
}

function relativeTime(t: number): string {
  const d = Date.now() - t;
  if (d < 60_000) return "just now";
  if (d < 3_600_000) return `${Math.floor(d / 60_000)}m ago`;
  if (d < 86_400_000) return `${Math.floor(d / 3_600_000)}h ago`;
  return new Date(t).toLocaleDateString();
}

function HistoryPanel({ filter }: { filter: string }) {
  const history = useWorkspace((s) => s.history);
  const ws = useWorkspace.getState;
  const f = filter.trim().toLowerCase();
  const list = f ? history.filter((h) => h.url.toLowerCase().includes(f) || h.method.toLowerCase() === f || String(h.status ?? "").startsWith(f)) : history;

  const open = (id: string) => {
    const h = ws().history.find((x) => x.id === id);
    if (!h) return;
    ws().openDraft(cloneRequest({ ...h.request, name: h.request.name || h.url }, false));
  };

  // group by day
  const groups = React.useMemo(() => {
    const out: { label: string; items: typeof list }[] = [];
    for (const h of list) {
      const label =
        new Date(h.at).toDateString() === new Date().toDateString()
          ? "Today"
          : new Date(h.at).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
      const g = out.at(-1);
      if (g && g.label === label) g.items.push(h);
      else out.push({ label, items: [h] });
    }
    return out;
  }, [list]);

  return (
    <div className="flex flex-col gap-2 pb-4">
      <SectionTitle
        action={
          history.length > 0 && (
            <Button
              size="xs"
              variant="ghost"
              className="h-5 text-[11px] normal-case"
              onClick={async () => {
                if (
                  await dialogs.confirm({
                    title: "Clear history?",
                    description: "All history entries will be removed.",
                    confirmText: "Clear",
                    destructive: true,
                  })
                ) {
                  ws().clearHistory();
                  toast.success("History cleared");
                }
              }}
            >
              Clear
            </Button>
          )
        }
      >
        History
      </SectionTitle>
      {list.length === 0 && <p className="px-3 text-xs text-muted-foreground">{f ? "No matches." : "Requests you send appear here."}</p>}
      {groups.map((g) => (
        <div key={g.label}>
          <div className="px-3 py-1 text-[11px] text-muted-foreground">{g.label}</div>
          <div className="px-1">
            {g.items.map((h) => (
              <div key={h.id} className="group/row flex items-center gap-1.5 rounded-md px-2 py-1 hover:bg-sidebar-accent">
                <button type="button" onClick={() => open(h.id)} className="flex min-w-0 flex-1 items-center gap-1.5 text-left" title={h.url}>
                  <MethodBadge method={h.method} short className="w-9 shrink-0 text-right" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12.5px]">{h.url.replace(/^https?:\/\//, "")}</span>
                    <span className="flex gap-2 text-[11px] text-muted-foreground tabular-nums">
                      <span className={cn(h.error ? "text-destructive" : h.status && h.status >= 400 ? "text-warning" : "text-success")}>
                        {h.error ?? h.status}
                      </span>
                      {h.timeMs !== undefined && <span>{Math.round(h.timeMs)} ms</span>}
                      <span>{relativeTime(h.at)}</span>
                    </span>
                  </span>
                </button>
                <Button
                  size="icon-xs"
                  variant="ghost"
                  aria-label="Remove from history"
                  className="text-muted-foreground opacity-0 group-hover/row:opacity-100"
                  onClick={() => ws().deleteHistory(h.id)}
                >
                  <X />
                </Button>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

const VIEWS: { id: SidebarView; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: "collections", label: "Collections", icon: Library },
  { id: "environments", label: "Environments", icon: Layers },
  { id: "history", label: "History", icon: History },
];

/** The collapsed sidebar: a slim rail of section icons; picking one opens the sidebar on that section. */
function SidebarRail({ onExpand }: { onExpand: () => void }) {
  const view = useWorkspace((s) => s.sidebarView);
  const setView = useWorkspace((s) => s.setSidebarView);
  return (
    <aside className="flex h-full min-h-0 flex-col items-center gap-1 bg-sidebar py-1.5 text-sidebar-foreground" aria-label="Sidebar" data-sidebar-rail>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button size="icon-sm" variant="ghost" aria-label="Expand sidebar" onClick={onExpand} className="text-muted-foreground">
            <PanelLeftOpen />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="right">Expand sidebar · Ctrl+B</TooltipContent>
      </Tooltip>
      <div className="my-0.5 h-px w-6 bg-border" />
      {VIEWS.map((v) => (
        <Tooltip key={v.id}>
          <TooltipTrigger asChild>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={v.label}
              aria-pressed={view === v.id}
              onClick={() => {
                setView(v.id);
                onExpand();
              }}
              className={cn("text-muted-foreground", view === v.id && "bg-sidebar-accent text-foreground")}
            >
              <v.icon />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="right">{v.label}</TooltipContent>
        </Tooltip>
      ))}
    </aside>
  );
}

export function Sidebar({ collapsed, onExpand, onCollapse }: { collapsed?: boolean; onExpand?: () => void; onCollapse?: () => void } = {}) {
  if (collapsed && onExpand) return <SidebarRail onExpand={onExpand} />;
  return <SidebarFull onCollapse={onCollapse} />;
}

function SidebarFull({ onCollapse }: { onCollapse?: () => void }) {
  const view = useWorkspace((s) => s.sidebarView);
  const setView = useWorkspace((s) => s.setSidebarView);
  const [filter, setFilter] = React.useState("");

  return (
    <aside className="@container flex h-full min-h-0 flex-col bg-sidebar text-sidebar-foreground" aria-label="Sidebar">
      <div className="flex items-center gap-0.5 border-b p-1.5">
        {/* tabs shrink rather than overflow: when the sidebar is narrow, the inactive ones show only their icon */}
        <div className="flex min-w-0 flex-1 items-center gap-0.5" role="tablist" aria-label="Sidebar sections">
          {VIEWS.map((v) => {
            const selected = view === v.id;
            return (
              <button
                key={v.id}
                role="tab"
                aria-selected={selected}
                aria-label={v.label}
                title={v.label}
                type="button"
                onClick={() => setView(v.id)}
                className={cn(
                  "flex min-w-0 items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium transition-colors",
                  selected
                    ? "flex-[1_1_auto] bg-background text-foreground shadow-xs dark:bg-sidebar-accent"
                    : "shrink-0 text-muted-foreground hover:text-foreground @[340px]:flex-[1_1_auto] @[340px]:shrink",
                )}
              >
                <v.icon className="size-3.5 shrink-0" />
                <span className={cn("truncate", !selected && "hidden @[340px]:inline")}>{v.label}</span>
              </button>
            );
          })}
        </div>
        {onCollapse && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button size="icon-xs" variant="ghost" aria-label="Collapse sidebar" onClick={onCollapse} className="shrink-0 text-muted-foreground">
                <PanelLeftClose />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Collapse sidebar · Ctrl+B</TooltipContent>
          </Tooltip>
        )}
      </div>
      <div className="p-2">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder={view === "collections" ? "Search requests" : view === "environments" ? "Search environments" : "Search history"}
            aria-label="Filter"
            className="h-7 w-full rounded-md border bg-background pr-7 pl-7 text-xs outline-none focus-visible:border-ring dark:bg-input/30"
          />
          {filter && (
            <button
              type="button"
              aria-label="Clear filter"
              onClick={() => setFilter("")}
              className="absolute top-1/2 right-1.5 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {view === "collections" && <CollectionsPanel filter={filter} />}
        {view === "environments" && <EnvironmentsPanel filter={filter} />}
        {view === "history" && <HistoryPanel filter={filter} />}
      </div>
    </aside>
  );
}
