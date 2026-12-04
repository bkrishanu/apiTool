"use client";

import * as React from "react";
import { useTheme } from "next-themes";
import { Code2, Database, FilePlus, FolderPlus, Keyboard, Layers, Moon, Network, Play, Settings, Terminal, Upload } from "lucide-react";
import { Command, CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from "@/components/ui/command";
import { MethodBadge } from "@/components/common/method-badge";
import { dialogs } from "@/components/dialogs/dialog-host";
import { flattenRequests } from "@/lib/tree";
import { useRuntime } from "@/store/runtime";
import { useWorkspace } from "@/store/workspace";

export function CommandPalette() {
  const open = useRuntime((s) => s.commandOpen);
  const setOpen = useRuntime((s) => s.setCommandOpen);
  const collections = useWorkspace((s) => s.collections);
  const environments = useWorkspace((s) => s.environments);
  const aepCollections = useRuntime((s) => s.aepCollections);
  const aepIndex = useRuntime((s) => s.aepIndex);
  const loadAepCollection = useRuntime((s) => s.loadAepCollection);
  const { resolvedTheme, setTheme } = useTheme();
  const ws = useWorkspace.getState;

  // the palette searches the whole AEP library, so load it when opened
  React.useEffect(() => {
    if (open && aepIndex) for (const c of aepIndex.collections) void loadAepCollection(c.id);
  }, [open, aepIndex, loadAepCollection]);

  const requests = React.useMemo(() => {
    const all = [...collections, ...Object.values(aepCollections).filter((t) => !collections.some((c) => c.id === t.id))];
    return all.flatMap((c) => flattenRequests(c.items).map((r) => ({ ...r, collection: c })));
  }, [collections, aepCollections]);

  const run = (fn: () => void) => {
    setOpen(false);
    setTimeout(fn, 0);
  };

  return (
    <CommandDialog open={open} onOpenChange={setOpen} title="Command palette" description="Search requests and run actions" className="sm:max-w-2xl">
      <Command loop>
        <CommandInput placeholder="Search requests, environments, actions…" />
        <CommandList className="max-h-[60vh]">
          <CommandEmpty>No results.</CommandEmpty>
          <CommandGroup heading="Actions">
            <CommandItem onSelect={() => run(() => ws().newTab())}>
              <FilePlus /> New request tab
            </CommandItem>
            <CommandItem
              onSelect={() =>
                run(async () => {
                  const name = await dialogs.prompt({
                    title: "New collection",
                    label: "Name",
                    initial: "My Collection",
                    confirmText: "Create",
                  });
                  if (name) ws().createCollection(name);
                })
              }
            >
              <FolderPlus /> New collection
            </CommandItem>
            <CommandItem onSelect={() => run(() => dialogs.import())}>
              <Upload /> Import collection / environment…
            </CommandItem>
            <CommandItem onSelect={() => run(() => dialogs.importCurl())}>
              <Terminal /> Import cURL…
            </CommandItem>
            <CommandItem onSelect={() => run(() => setTheme(resolvedTheme === "dark" ? "light" : "dark"))}>
              <Moon /> Toggle theme
            </CommandItem>
            <CommandItem onSelect={() => run(() => dialogs.queryService())}>
              <Database /> AEP: Query Service editor
            </CommandItem>
            <CommandItem onSelect={() => run(() => dialogs.schemaBrowser())}>
              <Network /> AEP: XDM schema browser
            </CommandItem>
            <CommandItem
              onSelect={() =>
                run(() => {
                  const t = ws().tabs.find((x) => x.id === ws().activeTabId);
                  if (t) dialogs.codeSnippet(t.id);
                })
              }
            >
              <Code2 /> Code snippet for the current request
            </CommandItem>
            <CommandItem onSelect={() => run(() => dialogs.settings())}>
              <Settings /> Settings
            </CommandItem>
            <CommandItem onSelect={() => run(() => dialogs.shortcuts())}>
              <Keyboard /> Keyboard shortcuts
            </CommandItem>
          </CommandGroup>
          {environments.length > 0 && (
            <>
              <CommandSeparator />
              <CommandGroup heading="Switch environment">
                {environments.map((e) => (
                  <CommandItem key={e.id} value={`env ${e.name}`} onSelect={() => run(() => ws().setActiveEnvironment(e.id))}>
                    <Layers /> {e.name}
                  </CommandItem>
                ))}
                <CommandItem value="env none" onSelect={() => run(() => ws().setActiveEnvironment(null))}>
                  <Layers /> No environment
                </CommandItem>
              </CommandGroup>
            </>
          )}
          {collections.length > 0 && (
            <>
              <CommandSeparator />
              <CommandGroup heading="Run collection">
                {collections.map((c) => (
                  <CommandItem key={c.id} value={`run ${c.name}`} onSelect={() => run(() => void dialogs.runner(c.id))}>
                    <Play /> Run “{c.name}”
                  </CommandItem>
                ))}
              </CommandGroup>
            </>
          )}
          <CommandSeparator />
          <CommandGroup heading="Requests">
            {requests.slice(0, 800).map(({ request, path, collection }) => (
              <CommandItem
                key={`${collection.id}-${request.id}`}
                value={`${request.method} ${request.name} ${collection.name} ${path.join(" ")} ${request.url}`}
                onSelect={() => run(() => ws().openRequest(collection.id, request))}
              >
                <MethodBadge method={request.method} short className="w-10 shrink-0" />
                <span className="min-w-0 flex-1 truncate">{request.name}</span>
                <span className="max-w-[45%] truncate text-xs text-muted-foreground">
                  {collection.name}
                  {path.length ? ` / ${path.join(" / ")}` : ""}
                </span>
              </CommandItem>
            ))}
          </CommandGroup>
        </CommandList>
      </Command>
    </CommandDialog>
  );
}
