"use client";

import * as React from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { MethodBadge } from "@/components/common/method-badge";
import { dialogs } from "@/components/dialogs/dialog-host";
import { cn } from "@/lib/utils";
import { useRuntime } from "@/store/runtime";
import { useWorkspace } from "@/store/workspace";

export async function closeTabWithConfirm(tabId: string) {
  const ws = useWorkspace.getState();
  const tab = ws.tabs.find((t) => t.id === tabId);
  if (!tab) return;
  if (tab.dirty) {
    const ok = await dialogs.confirm({
      title: "Close without saving?",
      description: `“${tab.draft.name}” has unsaved changes.`,
      confirmText: "Discard changes",
      destructive: true,
    });
    if (!ok) return;
  }
  ws.closeTab(tabId);
  useRuntime.getState().clearResponse(tabId);
}

export function TabsBar() {
  const tabs = useWorkspace((s) => s.tabs);
  const activeTabId = useWorkspace((s) => s.activeTabId);
  const setActiveTab = useWorkspace((s) => s.setActiveTab);
  const newTab = useWorkspace((s) => s.newTab);
  const pinTab = useWorkspace((s) => s.pinTab);
  const closeOthers = useWorkspace((s) => s.closeOtherTabs);
  const loadingIds = useRuntime((s) =>
    Object.entries(s.responses)
      .filter(([, r]) => r.loading)
      .map(([id]) => id)
      .join(","),
  );
  const scrollRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    scrollRef.current?.querySelector<HTMLElement>("[data-active=true]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [activeTabId]);

  return (
    <div className="flex h-9 shrink-0 items-stretch border-b bg-muted/30">
      <div ref={scrollRef} role="tablist" aria-label="Open requests" className="flex min-w-0 flex-1 items-stretch overflow-x-auto [scrollbar-width:none]">
        {tabs.map((t) => {
          const active = t.id === activeTabId;
          return (
            <ContextMenu key={t.id}>
              <ContextMenuTrigger asChild>
                <div
                  role="tab"
                  aria-selected={active}
                  data-active={active}
                  tabIndex={0}
                  onClick={() => setActiveTab(t.id)}
                  onDoubleClick={() => pinTab(t.id)}
                  onAuxClick={(e) => e.button === 1 && void closeTabWithConfirm(t.id)}
                  onKeyDown={(e) => e.key === "Enter" && setActiveTab(t.id)}
                  className={cn(
                    "group relative flex max-w-56 min-w-32 shrink-0 cursor-pointer items-center gap-1.5 border-r px-3 text-xs outline-none select-none focus-visible:bg-muted",
                    active ? "bg-background text-foreground" : "text-muted-foreground hover:bg-background/60",
                  )}
                  title={t.draft.url || t.draft.name}
                >
                  {active && <span className="absolute inset-x-0 top-0 h-0.5 bg-primary" />}
                  <MethodBadge method={t.draft.method} short />
                  <span className={cn("min-w-0 flex-1 truncate", t.preview && "italic")}>{t.draft.name || "Untitled"}</span>
                  {loadingIds.includes(t.id) && <span className="size-1.5 animate-pulse rounded-full bg-primary" />}
                  <button
                    type="button"
                    aria-label={`Close ${t.draft.name}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      void closeTabWithConfirm(t.id);
                    }}
                    className="relative flex size-4 shrink-0 items-center justify-center rounded hover:bg-muted-foreground/15"
                  >
                    {t.dirty && <span className="absolute size-2 rounded-full bg-primary group-hover:hidden" />}
                    <X className={cn("size-3", t.dirty && "invisible group-hover:visible")} />
                  </button>
                </div>
              </ContextMenuTrigger>
              <ContextMenuContent>
                <ContextMenuItem onSelect={() => void closeTabWithConfirm(t.id)}>Close</ContextMenuItem>
                <ContextMenuItem onSelect={() => closeOthers(t.id)}>Close others</ContextMenuItem>
                <ContextMenuSeparator />
                <ContextMenuItem onSelect={() => pinTab(t.id)} disabled={!t.preview}>
                  Keep open
                </ContextMenuItem>
              </ContextMenuContent>
            </ContextMenu>
          );
        })}
      </div>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button size="icon-sm" variant="ghost" className="m-1 shrink-0" aria-label="New request tab" onClick={newTab}>
            <Plus />
          </Button>
        </TooltipTrigger>
        <TooltipContent>New tab (Alt+T)</TooltipContent>
      </Tooltip>
    </div>
  );
}
