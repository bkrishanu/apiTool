"use client";

import { useTheme } from "next-themes";
import { ChevronDown, CircleHelp, Command, Eye, FilePlus, FolderPlus, Keyboard, Layers, Menu, Moon, Settings, Sun, Terminal, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Kbd } from "@/components/ui/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { FerryLogo } from "@/components/common/ferry-logo";
import { dialogs } from "@/components/dialogs/dialog-host";
import { TokenIndicator } from "./token-indicator";
import { EnvColorDot } from "@/components/common/env-color";
import { envColorValue } from "@/lib/env-colors";
import { AccountMenu } from "@/components/account/account-menu";
import { createAepEnvironment } from "@/lib/aep-client";
import { useRuntime } from "@/store/runtime";
import { useWorkspace } from "@/store/workspace";

export function EnvironmentSwitcher() {
  const environments = useWorkspace((s) => s.environments);
  const activeId = useWorkspace((s) => s.activeEnvironmentId);
  const setActive = useWorkspace((s) => s.setActiveEnvironment);
  const active = environments.find((e) => e.id === activeId);
  const color = envColorValue(active?.color);
  return (
    <div className="flex items-center">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            className="max-w-56 rounded-r-none"
            data-env-switcher
            data-env-color={active?.color}
            aria-label="Active environment"
            style={color ? { borderColor: color, background: `color-mix(in oklch, ${color} 14%, transparent)` } : undefined}
          >
            {active?.color ? <EnvColorDot color={active.color} /> : <Layers className="text-muted-foreground" />}
            <span className="truncate" style={color ? { color } : undefined}>
              {active?.name ?? "No environment"}
            </span>
            <ChevronDown className="size-3 text-muted-foreground" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          <DropdownMenuLabel className="text-xs">Active environment</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={activeId ?? "none"} onValueChange={(v) => setActive(v === "none" ? null : v)}>
            <DropdownMenuRadioItem value="none">No environment</DropdownMenuRadioItem>
            {environments.map((e) => (
              <DropdownMenuRadioItem key={e.id} value={e.id}>
                <EnvColorDot color={e.color} />
                <span className="truncate">{e.name}</span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={async () => {
              const name = await dialogs.prompt({ title: "New environment", label: "Name", initial: "New Environment", confirmText: "Create" });
              if (name) dialogs.environment(useWorkspace.getState().createEnvironment(name));
            }}
          >
            <FolderPlus /> New environment
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={async () => {
              const name = await dialogs.prompt({
                title: "New AEP environment",
                label: "Name (e.g. the Developer Console project)",
                initial: "AEP – Project B",
                confirmText: "Create",
              });
              if (!name) return;
              const id = createAepEnvironment(name);
              setActive(id);
              dialogs.environment(id);
            }}
          >
            <FolderPlus /> New AEP environment (from template)
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => dialogs.import()}>
            <Upload /> Import from JSON…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="outline"
            size="icon-sm"
            className="-ml-px size-8 rounded-l-none"
            style={color ? { borderColor: color } : undefined}
            aria-label="View environment variables"
            disabled={!active}
            onClick={() => active && dialogs.environment(active.id)}
          >
            <Eye />
          </Button>
        </TooltipTrigger>
        <TooltipContent>Edit variables</TooltipContent>
      </Tooltip>
    </div>
  );
}

export function TopBar({ onToggleSidebar }: { onToggleSidebar: () => void }) {
  const { resolvedTheme, setTheme } = useTheme();
  const setCommandOpen = useRuntime((s) => s.setCommandOpen);
  const newTab = useWorkspace((s) => s.newTab);
  const sendMode = useWorkspace((s) => s.settings.sendMode);
  const envColor = useWorkspace((s) => envColorValue(s.environments.find((e) => e.id === s.activeEnvironmentId)?.color));

  return (
    <header className="relative flex h-12 shrink-0 items-center gap-2 border-b bg-background px-2 sm:px-3">
      {/* the active environment's colour across the top of the window, e.g. red for production */}
      {envColor && <div aria-hidden data-env-strip className="absolute inset-x-0 top-0 h-[3px]" style={{ background: envColor }} />}
      <Button size="icon-sm" variant="ghost" aria-label="Toggle sidebar" onClick={onToggleSidebar}>
        <Menu />
      </Button>
      <FerryLogo className="mr-1 hidden text-[15px] sm:flex" />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="sm" variant="ghost">
            <FilePlus /> <span className="hidden sm:inline">New</span> <ChevronDown className="size-3" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-56">
          <DropdownMenuItem onSelect={newTab}>
            <FilePlus /> Request tab
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={async () => {
              const name = await dialogs.prompt({ title: "New collection", label: "Name", initial: "My Collection", confirmText: "Create" });
              if (name) useWorkspace.getState().createCollection(name);
            }}
          >
            <FolderPlus /> Collection
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={async () => {
              const name = await dialogs.prompt({ title: "New environment", label: "Name", initial: "New Environment", confirmText: "Create" });
              if (name) dialogs.environment(useWorkspace.getState().createEnvironment(name));
            }}
          >
            <Layers /> Environment
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => dialogs.import()}>
            <Upload /> Import…
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => dialogs.importCurl()}>
            <Terminal /> Import cURL…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <button
        type="button"
        onClick={() => setCommandOpen(true)}
        className="mx-auto hidden h-8 w-full max-w-md items-center gap-2 rounded-md border bg-muted/40 px-2.5 text-xs text-muted-foreground transition-colors hover:bg-muted md:flex"
      >
        <Command className="size-3.5" />
        <span className="flex-1 text-left">Search requests, environments and actions…</span>
        <Kbd>Ctrl K</Kbd>
      </button>
      <div className="flex-1 md:hidden" />

      <div className="flex items-center gap-1">
        {sendMode === "direct" && (
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="hidden rounded-full border border-warning/40 px-2 py-0.5 text-[10px] font-medium text-warning lg:inline">Direct mode</span>
            </TooltipTrigger>
            <TooltipContent>Requests are sent straight from your browser (CORS applies). Change in Settings.</TooltipContent>
          </Tooltip>
        )}
        <TokenIndicator />
        <EnvironmentSwitcher />
        <Tooltip>
          <TooltipTrigger asChild>
            <Button size="icon-sm" variant="ghost" aria-label="Toggle theme" onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}>
              {resolvedTheme === "dark" ? <Sun /> : <Moon />}
            </Button>
          </TooltipTrigger>
          <TooltipContent>Toggle theme</TooltipContent>
        </Tooltip>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="icon-sm" variant="ghost" aria-label="Help">
              <CircleHelp />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => dialogs.shortcuts()}>
              <Keyboard /> Keyboard shortcuts
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <a href="https://developer.adobe.com/experience-platform-apis/" target="_blank" rel="noreferrer noopener">
                AEP API reference
              </a>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <a
                href="https://developer.adobe.com/developer-console/docs/guides/authentication/ServerToServerAuthentication/implementation/"
                target="_blank"
                rel="noreferrer noopener"
              >
                Adobe OAuth Server-to-Server guide
              </a>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <AccountMenu />
        <Tooltip>
          <TooltipTrigger asChild>
            <Button size="icon-sm" variant="ghost" aria-label="Settings" onClick={() => dialogs.settings()}>
              <Settings />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Settings</TooltipContent>
        </Tooltip>
      </div>
    </header>
  );
}
