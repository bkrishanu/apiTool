"use client";

import * as React from "react";
import { toast } from "sonner";
import { Group, Panel, Separator, useDefaultLayout, usePanelRef } from "react-resizable-panels";
import { FilePlus, Layers, Library, Terminal, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { FerryMark } from "@/components/common/ferry-logo";
import { DialogHost, dialogs } from "@/components/dialogs/dialog-host";
import { RequestEditor } from "@/components/request/request-editor";
import { ResponseViewer } from "@/components/response/response-viewer";
import { Sidebar } from "@/components/sidebar/sidebar";
import { CommandPalette } from "./command-palette";
import { closeTabWithConfirm, TabsBar } from "./tabs-bar";
import { TopBar } from "./top-bar";
import { aepEnvironmentVariables, AEP_ENVIRONMENT_NAME } from "@/lib/aep";
import { toCurl } from "@/lib/curl";
import { prepareForDisplay, sendTab } from "@/lib/execute";
import { newId } from "@/lib/id";
import { cn } from "@/lib/utils";
import { useRuntime } from "@/store/runtime";
import { useActiveTab, useWorkspace } from "@/store/workspace";

function useMediaQuery(query: string) {
  const [matches, setMatches] = React.useState(() => typeof window !== "undefined" && window.matchMedia(query).matches);
  React.useEffect(() => {
    const mql = window.matchMedia(query);
    const onChange = () => setMatches(mql.matches);
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, [query]);
  return matches;
}

/** First run: create the AEP environment template and open the "Get access token" request. */
async function seedWorkspace() {
  const ws = useWorkspace.getState();
  if (ws.seeded) return;
  ws.markSeeded();
  if (!ws.environments.some((e) => e.name === AEP_ENVIRONMENT_NAME)) {
    const id = ws.createEnvironment(
      AEP_ENVIRONMENT_NAME,
      aepEnvironmentVariables(() => newId()),
    );
    ws.setActiveEnvironment(id);
  }
  ws.setExpanded("aep-getting-started", true);
  const col = await useRuntime.getState().loadAepCollection("aep-getting-started");
  const first = col?.items.find((i) => i.kind === "request");
  if (col && first?.kind === "request" && useWorkspace.getState().tabs.length === 0) useWorkspace.getState().openRequest(col.id, first);
}

function SeparatorHandle({ vertical }: { vertical?: boolean }) {
  return (
    <Separator
      className={cn(
        "relative shrink-0 bg-border transition-colors outline-none data-[separator=active]:bg-primary data-[separator=hover]:bg-primary/60 focus-visible:bg-primary",
        vertical ? "h-px" : "w-px",
      )}
    />
  );
}

function EmptyWorkspace() {
  const newTab = useWorkspace((s) => s.newTab);
  const setSidebarView = useWorkspace((s) => s.setSidebarView);
  return (
    <div className="flex h-full items-center justify-center overflow-auto p-8">
      <div className="flex max-w-lg flex-col items-center text-center">
        <FerryMark className="size-12" />
        <h1 className="mt-4 text-xl font-semibold tracking-tight">Welcome to Ferry</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Build requests, organise them in collections, switch environments and inspect every header that goes over the wire. The Adobe Experience Platform APIs
          are pre-loaded in the sidebar.
        </p>
        <div className="mt-6 grid w-full gap-2 sm:grid-cols-2">
          <Button variant="outline" className="h-auto justify-start py-3" onClick={newTab}>
            <FilePlus className="text-primary" />
            <span className="flex flex-col items-start">
              <span>New request</span>
              <span className="text-xs font-normal text-muted-foreground">Alt + T</span>
            </span>
          </Button>
          <Button variant="outline" className="h-auto justify-start py-3" onClick={() => setSidebarView("collections")}>
            <Library className="text-primary" />
            <span className="flex flex-col items-start">
              <span>Browse AEP APIs</span>
              <span className="text-xs font-normal text-muted-foreground">29 collections</span>
            </span>
          </Button>
          <Button variant="outline" className="h-auto justify-start py-3" onClick={() => setSidebarView("environments")}>
            <Layers className="text-primary" />
            <span className="flex flex-col items-start">
              <span>Set up environment</span>
              <span className="text-xs font-normal text-muted-foreground">Client ID, org, sandbox</span>
            </span>
          </Button>
          <Button variant="outline" className="h-auto justify-start py-3" onClick={() => dialogs.import()}>
            <Upload className="text-primary" />
            <span className="flex flex-col items-start">
              <span>Import</span>
              <span className="text-xs font-normal text-muted-foreground">Postman, cURL, JSON</span>
            </span>
          </Button>
        </div>
        <p className="mt-6 flex items-center gap-1.5 text-xs text-muted-foreground">
          <Terminal className="size-3.5" /> Tip: paste a cURL command into the URL bar, or press <Kbd>Ctrl K</Kbd> to search everything.
        </p>
      </div>
    </div>
  );
}

function RequestWorkspace({ isMobile }: { isMobile: boolean }) {
  const tab = useActiveTab();
  const layout = useWorkspace((s) => s.settings.layout);
  const vertical = isMobile || layout === "stacked";
  const saved = useDefaultLayout({ id: vertical ? "ferry-req-res-v" : "ferry-req-res-h", storage: typeof window !== "undefined" ? localStorage : undefined });
  if (!tab) return <EmptyWorkspace />;
  return (
    <Group
      key={vertical ? "v" : "h"}
      orientation={vertical ? "vertical" : "horizontal"}
      defaultLayout={saved.defaultLayout}
      onLayoutChanged={saved.onLayoutChanged}
      className="min-h-0 flex-1"
    >
      <Panel id="request" minSize={vertical ? 160 : 320} defaultSize="50">
        <RequestEditor key={tab.id} tab={tab} />
      </Panel>
      <SeparatorHandle vertical={vertical} />
      <Panel id="response" minSize={vertical ? 120 : 300} defaultSize="50">
        <section aria-label="Response" className="h-full min-h-0">
          <ResponseViewer key={tab.id} tabId={tab.id} />
        </section>
      </Panel>
    </Group>
  );
}

function useShortcuts(toggleSidebar: () => void) {
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const ws = useWorkspace.getState();
      const active = ws.tabs.find((t) => t.id === ws.activeTabId);
      const target = e.target as HTMLElement | null;
      const typing = !!target && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));

      if (mod && e.key === "Enter") {
        if (active) {
          e.preventDefault();
          void sendTab(active.id);
        }
      } else if (mod && !e.shiftKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (active) {
          if (ws.saveTab(active.id)) toast.success("Saved");
          else dialogs.saveAs(active.id);
        }
      } else if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        useRuntime.getState().setCommandOpen(true);
      } else if (mod && e.key.toLowerCase() === "b") {
        e.preventDefault();
        toggleSidebar();
      } else if (mod && e.key.toLowerCase() === "e") {
        e.preventDefault();
        document.querySelector<HTMLButtonElement>("[data-env-switcher]")?.click();
      } else if (mod && e.shiftKey && e.key.toLowerCase() === "c") {
        if (active) {
          e.preventDefault();
          void navigator.clipboard.writeText(toCurl(prepareForDisplay(active.draft, active.origin, "resolved"))).then(() => toast.success("cURL copied"));
        }
      } else if (e.altKey && !mod && e.code === "KeyT") {
        e.preventDefault();
        ws.newTab();
      } else if (e.altKey && !mod && e.code === "KeyW") {
        if (active) {
          e.preventDefault();
          void closeTabWithConfirm(active.id);
        }
      } else if (mod && e.altKey && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {
        const idx = ws.tabs.findIndex((t) => t.id === ws.activeTabId);
        if (idx >= 0 && ws.tabs.length > 1) {
          e.preventDefault();
          const next = (idx + (e.key === "ArrowRight" ? 1 : -1) + ws.tabs.length) % ws.tabs.length;
          ws.setActiveTab(ws.tabs[next].id);
        }
      } else if (e.key === "?" && !typing && !mod) {
        e.preventDefault();
        dialogs.shortcuts();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleSidebar]);
}

/** Width of the collapsed sidebar: a rail of section icons, so the sidebar never disappears entirely. */
const SIDEBAR_RAIL_PX = 44;

export function Workspace() {
  const isMobile = useMediaQuery("(max-width: 767px)");
  const [mobileSidebar, setMobileSidebar] = React.useState(false);
  const sidebarRef = usePanelRef();
  const [sidebarCollapsed, setSidebarCollapsed] = React.useState(false);
  const saved = useDefaultLayout({ id: "ferry-main", storage: localStorage });

  React.useEffect(() => {
    void seedWorkspace();
  }, []);

  // close the mobile drawer when a request is opened
  React.useEffect(
    () =>
      useWorkspace.subscribe((s, prev) => {
        if (s.activeTabId !== prev.activeTabId) setMobileSidebar(false);
      }),
    [],
  );

  const expandSidebar = React.useCallback(() => sidebarRef.current?.expand(), [sidebarRef]);
  const collapseSidebar = React.useCallback(() => sidebarRef.current?.collapse(), [sidebarRef]);

  const toggleSidebar = React.useCallback(() => {
    if (isMobile) return setMobileSidebar((v) => !v);
    const p = sidebarRef.current;
    if (!p) return;
    if (p.isCollapsed()) p.expand();
    else p.collapse();
  }, [isMobile, sidebarRef]);

  useShortcuts(toggleSidebar);

  const main = (
    <main className="flex h-full min-h-0 min-w-0 flex-col">
      <TabsBar />
      <RequestWorkspace isMobile={isMobile} />
    </main>
  );

  return (
    <div className="flex h-dvh flex-col bg-background">
      <TopBar onToggleSidebar={toggleSidebar} />
      {isMobile ? (
        <div className="relative min-h-0 flex-1">
          {main}
          {mobileSidebar && (
            <>
              <div className="fixed inset-0 z-40 bg-black/40" onClick={() => setMobileSidebar(false)} aria-hidden />
              <div className="fixed inset-y-0 left-0 z-50 w-[85vw] max-w-sm border-r shadow-xl">
                <Sidebar />
              </div>
            </>
          )}
        </div>
      ) : (
        <Group orientation="horizontal" defaultLayout={saved.defaultLayout} onLayoutChanged={saved.onLayoutChanged} className="min-h-0 flex-1">
          <Panel
            id="sidebar"
            panelRef={sidebarRef}
            defaultSize={340}
            minSize={240}
            maxSize={560}
            collapsible
            collapsedSize={SIDEBAR_RAIL_PX}
            groupResizeBehavior="preserve-pixel-size"
            onResize={(size) => setSidebarCollapsed(size.inPixels < SIDEBAR_RAIL_PX + 8)}
          >
            <Sidebar collapsed={sidebarCollapsed} onExpand={expandSidebar} onCollapse={collapseSidebar} />
          </Panel>
          <SeparatorHandle />
          <Panel id="main" minSize={420}>
            {main}
          </Panel>
        </Group>
      )}
      <CommandPalette />
      <DialogHost />
    </div>
  );
}
