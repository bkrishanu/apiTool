"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { newCollection, newEnvironment, newFolder, newRequest, variable } from "@/lib/factories";
import { newId } from "@/lib/id";
import { cloneRequest, cloneTree, findItem, insertItem, isDescendant, locate, mapItem, removeItem } from "@/lib/tree";
import type {
  Collection,
  Environment,
  FolderItem,
  HistoryEntry,
  OpenTab,
  RequestItem,
  Settings,
  TokenCacheEntry,
  TokenTimer,
  TreeItem,
  Variable,
  VariableScope,
} from "@/lib/types";
import { createDebouncedIdbStorage } from "./idb-storage";
import { setCounterSource } from "@/lib/variables";
import { useRuntime } from "./runtime";

export type SidebarView = "collections" | "environments" | "history";

export interface WorkspaceState {
  collections: Collection[];
  environments: Environment[];
  activeEnvironmentId: string | null;
  globals: Variable[];
  tabs: OpenTab[];
  activeTabId: string | null;
  history: HistoryEntry[];
  tokens: Record<string, TokenCacheEntry>;
  /** Keyed by `${environmentId ?? "none"}|${variable ?? label}`. */
  tokenTimers: Record<string, TokenTimer>;
  settings: Settings;
  /** Last value each {{$counter}} sent, by counter name ("default" for {{$counter}}). */
  counters: Record<string, number>;
  expanded: Record<string, boolean>;
  sidebarView: SidebarView;
  seeded: boolean;

  // collections
  createCollection: (name: string) => string;
  addCollection: (col: Collection) => string;
  updateCollection: (id: string, patch: Partial<Omit<Collection, "id">>) => void;
  deleteCollection: (id: string) => void;
  /** Drop the user's edits to an AEP library collection and go back to the default. */
  resetLibraryCollection: (id: string) => void;
  duplicateCollection: (id: string) => void;
  addItem: (collectionId: string, parentId: string | null, item: TreeItem) => void;
  updateItem: (collectionId: string, itemId: string, fn: (item: TreeItem) => TreeItem) => void;
  deleteItem: (collectionId: string, itemId: string) => void;
  duplicateItem: (collectionId: string, itemId: string) => void;
  moveItem: (fromCollectionId: string, itemId: string, toCollectionId: string, parentId: string | null, index?: number) => void;
  newRequestIn: (collectionId: string, parentId: string | null) => void;
  newFolderIn: (collectionId: string, parentId: string | null, name?: string) => string;

  // tabs
  openRequest: (collectionId: string, request: RequestItem, opts?: { preview?: boolean }) => void;
  openDraft: (request: RequestItem) => void;
  newTab: () => void;
  closeTab: (tabId: string) => void;
  closeOtherTabs: (tabId: string) => void;
  setActiveTab: (tabId: string) => void;
  updateDraft: (tabId: string, fn: (draft: RequestItem) => RequestItem) => void;
  pinTab: (tabId: string) => void;
  /** Returns false when the request needs "Save as" (unsaved, or the origin is read-only). */
  saveTab: (tabId: string) => boolean;
  saveTabAs: (tabId: string, collectionId: string, parentId: string | null, name: string) => void;

  // environments & variables
  createEnvironment: (name: string, variables?: Variable[]) => string;
  updateEnvironment: (id: string, patch: Partial<Omit<Environment, "id">>) => void;
  deleteEnvironment: (id: string) => void;
  duplicateEnvironment: (id: string) => void;
  setActiveEnvironment: (id: string | null) => void;
  setGlobals: (vars: Variable[]) => void;
  /** Upsert a variable value (used by captures and token refresh). */
  /** Upsert a variable. `environmentId` pins the environment (default: the active one). */
  setVariableValue: (
    scope: VariableScope,
    key: string,
    value: string,
    opts?: { collectionId?: string; environmentId?: string | null; secret?: boolean },
  ) => VariableScope;

  // history
  addHistory: (entry: HistoryEntry) => void;
  deleteHistory: (id: string) => void;
  clearHistory: () => void;

  // misc
  setToken: (key: string, entry: TokenCacheEntry | null) => void;
  recordTokenTimer: (timer: TokenTimer) => void;
  clearTokenTimer: (key: string) => void;
  updateSettings: (patch: Partial<Settings>) => void;
  /** Count a counter up and return its new value. */
  nextCounter: (name: string) => number;
  /** Start a counter (or, with no name, every counter) again from 1. */
  resetCounter: (name?: string) => void;
  setExpanded: (id: string, open: boolean) => void;
  setSidebarView: (view: SidebarView) => void;
  markSeeded: () => void;
  replaceWorkspace: (data: { collections: Collection[]; environments: Environment[]; globals: Variable[] }, mode: "merge" | "replace") => void;
}

const MAX_HISTORY = 200;

export const DEFAULT_SETTINGS: Settings = {
  sendMode: "proxy",
  timeoutMs: 30000,
  followRedirects: true,
  layout: "stacked",
  generateTimeZone: "UTC",
};

function touch(c: Collection): Collection {
  return { ...c, updatedAt: Date.now() };
}

/**
 * AEP library collections are copy-on-write: they are served from static files until the user changes
 * something, then the user's own copy (same id, `library: true`) is stored — and synced — in the workspace.
 * New accounts therefore start with the default library, and every edit is kept per user.
 */
function ensureLibraryCopy(...ids: (string | undefined)[]) {
  for (const id of ids) {
    if (!id) continue;
    const s = useWorkspace.getState();
    if (s.collections.some((c) => c.id === id)) continue;
    const template = useRuntime.getState().aepCollections[id];
    if (!template) continue;
    const copy: Collection = { ...structuredClone(template), library: true, updatedAt: Date.now() };
    delete copy.readOnly;
    useWorkspace.setState({ collections: [...s.collections, copy] });
  }
}

function upsertVar(list: Variable[], key: string, value: string, secret?: boolean): Variable[] {
  const idx = list.findIndex((v) => v.key === key);
  if (idx >= 0) {
    const copy = [...list];
    copy[idx] = { ...copy[idx], value, enabled: true, ...(secret ? { secret } : {}) };
    return copy;
  }
  return [...list, variable(key, value, !!secret)];
}

export const useWorkspace = create<WorkspaceState>()(
  persist(
    (set, get) => ({
      collections: [],
      environments: [],
      activeEnvironmentId: null,
      globals: [],
      tabs: [],
      activeTabId: null,
      history: [],
      tokens: {},
      tokenTimers: {},
      settings: DEFAULT_SETTINGS,
      counters: {},
      expanded: {},
      sidebarView: "collections",
      seeded: false,

      /* ---------------- collections ---------------- */
      createCollection: (name) => {
        const col = newCollection(name);
        set((s) => ({ collections: [...s.collections, col], expanded: { ...s.expanded, [col.id]: true } }));
        return col.id;
      },
      addCollection: (col) => {
        set((s) => ({ collections: [...s.collections, col], expanded: { ...s.expanded, [col.id]: true } }));
        return col.id;
      },
      updateCollection: (id, patch) => {
        ensureLibraryCopy(id);
        set((s) => ({ collections: s.collections.map((c) => (c.id === id ? touch({ ...c, ...patch }) : c)) }));
      },
      deleteCollection: (id) =>
        set((s) => {
          const tabs = s.tabs
            .filter((t) => t.origin?.collectionId !== id || t.dirty)
            .map((t) => (t.origin?.collectionId === id ? { ...t, origin: undefined } : t));
          return {
            collections: s.collections.filter((c) => c.id !== id),
            tabs,
            activeTabId: tabs.some((t) => t.id === s.activeTabId) ? s.activeTabId : (tabs.at(-1)?.id ?? null),
          };
        }),
      resetLibraryCollection: (id) =>
        set((s) => {
          const template = useRuntime.getState().aepCollections[id];
          // clean tabs show the default again; unsaved edits stay open (detached if their request is gone)
          const tabs = s.tabs.flatMap((t) => {
            if (t.origin?.collectionId !== id) return [t];
            const req = template ? findItem(template.items, t.origin.requestId) : undefined;
            if (req?.kind === "request") return [t.dirty ? t : { ...t, draft: cloneRequest(req, true) }];
            return t.dirty ? [{ ...t, origin: undefined }] : [];
          });
          return {
            collections: s.collections.filter((c) => !(c.id === id && c.library)),
            tabs,
            activeTabId: tabs.some((t) => t.id === s.activeTabId) ? s.activeTabId : (tabs.at(-1)?.id ?? null),
          };
        }),
      duplicateCollection: (id) => {
        const src = get().collections.find((c) => c.id === id) ?? useRuntime.getState().aepCollections[id];
        if (!src) return;
        const copy = newCollection(`${src.name} (copy)`, {
          description: src.description,
          auth: structuredClone(src.auth),
          headers: src.headers.map((h) => ({ ...h, id: newId() })),
          variables: src.variables.map((v) => ({ ...v, id: newId() })),
          items: cloneTree(src.items),
          source: src.source,
        });
        get().addCollection(copy);
      },
      addItem: (collectionId, parentId, item) => {
        ensureLibraryCopy(collectionId);
        set((s) => ({
          collections: s.collections.map((c) => (c.id === collectionId ? touch({ ...c, items: insertItem(c.items, parentId, item) }) : c)),
          expanded: { ...s.expanded, [collectionId]: true, ...(parentId ? { [parentId]: true } : {}) },
        }));
      },
      updateItem: (collectionId, itemId, fn) => {
        ensureLibraryCopy(collectionId);
        set((s) => {
          let renamed: TreeItem | undefined;
          const collections = s.collections.map((c) => {
            if (c.id !== collectionId) return c;
            return touch({
              ...c,
              items: mapItem(c.items, itemId, (it) => {
                renamed = fn(it);
                return renamed;
              }),
            });
          });
          // keep clean tabs in sync with the saved request
          const tabs = s.tabs.map((t) =>
            t.origin?.requestId === itemId && renamed?.kind === "request"
              ? t.dirty
                ? { ...t, draft: { ...t.draft, name: renamed.name } }
                : { ...t, draft: cloneRequest(renamed, true) }
              : t,
          );
          return { collections, tabs };
        });
      },
      deleteItem: (collectionId, itemId) => {
        ensureLibraryCopy(collectionId);
        set((s) => {
          const col = s.collections.find((c) => c.id === collectionId);
          if (!col) return {};
          const target = findItem(col.items, itemId);
          const removedIds = new Set<string>();
          const collect = (it: TreeItem) => {
            removedIds.add(it.id);
            if (it.kind === "folder") it.items.forEach(collect);
          };
          if (target) collect(target);
          const tabs = s.tabs
            .filter((t) => !(t.origin && removedIds.has(t.origin.requestId) && !t.dirty))
            .map((t) => (t.origin && removedIds.has(t.origin.requestId) ? { ...t, origin: undefined } : t));
          return {
            collections: s.collections.map((c) => (c.id === collectionId ? touch({ ...c, items: removeItem(c.items, itemId).items }) : c)),
            tabs,
            activeTabId: tabs.some((t) => t.id === s.activeTabId) ? s.activeTabId : (tabs.at(-1)?.id ?? null),
          };
        });
      },
      duplicateItem: (collectionId, itemId) => {
        ensureLibraryCopy(collectionId);
        set((s) => ({
          collections: s.collections.map((c) => {
            if (c.id !== collectionId) return c;
            const item = findItem(c.items, itemId);
            const loc = locate(c.items, itemId);
            if (!item || !loc) return c;
            const copy = cloneTree([item])[0];
            copy.name = `${item.name} (copy)`;
            return touch({ ...c, items: insertItem(c.items, loc.parentId, copy, loc.index + 1) });
          }),
        }));
      },
      moveItem: (fromCollectionId, itemId, toCollectionId, parentId, index) => {
        ensureLibraryCopy(fromCollectionId, toCollectionId);
        set((s) => {
          if (parentId === itemId) return {};
          const from = s.collections.find((c) => c.id === fromCollectionId);
          const to = s.collections.find((c) => c.id === toCollectionId);
          if (!from || !to || to.readOnly) return {};
          if (parentId && fromCollectionId === toCollectionId && isDescendant(from.items, itemId, parentId)) return {};
          const loc = locate(from.items, itemId);
          const { items: afterRemove, removed } = removeItem(from.items, itemId);
          if (!removed) return {};
          let insertAt = index;
          // moving down inside the same container: account for the removed slot
          if (fromCollectionId === toCollectionId && loc && loc.parentId === parentId && insertAt !== undefined && loc.index < insertAt) insertAt -= 1;
          const tabs = s.tabs.map((t) =>
            t.origin?.requestId && removed && (t.origin.requestId === removed.id || (removed.kind === "folder" && findItem(removed.items, t.origin.requestId)))
              ? { ...t, origin: { ...t.origin, collectionId: toCollectionId } }
              : t,
          );
          const collections = s.collections.map((c) => {
            if (c.id === fromCollectionId && c.id === toCollectionId) return touch({ ...c, items: insertItem(afterRemove, parentId, removed, insertAt) });
            if (c.id === fromCollectionId) return touch({ ...c, items: afterRemove });
            if (c.id === toCollectionId) return touch({ ...c, items: insertItem(c.items, parentId, removed, insertAt) });
            return c;
          });
          return { collections, tabs };
        });
      },
      newRequestIn: (collectionId, parentId) => {
        const req = newRequest();
        get().addItem(collectionId, parentId, req);
        get().openRequest(collectionId, req);
      },
      newFolderIn: (collectionId, parentId, name) => {
        const folder: FolderItem = newFolder(name ?? "New Folder");
        get().addItem(collectionId, parentId, folder);
        return folder.id;
      },

      /* ---------------- tabs ---------------- */
      openRequest: (collectionId, request, opts) =>
        set((s) => {
          const existing = s.tabs.find((t) => t.origin?.collectionId === collectionId && t.origin.requestId === request.id);
          if (existing) {
            return {
              activeTabId: existing.id,
              tabs: opts?.preview ? s.tabs : s.tabs.map((t) => (t.id === existing.id ? { ...t, preview: false } : t)),
            };
          }
          const tab = {
            id: newId("tab"),
            draft: cloneRequest(request, true),
            origin: { collectionId, requestId: request.id },
            dirty: false,
            preview: !!opts?.preview,
          };
          // a clean preview tab gets replaced by the next preview
          const replaceIdx = opts?.preview ? s.tabs.findIndex((t) => t.preview && !t.dirty) : -1;
          const tabs = [...s.tabs];
          if (replaceIdx >= 0) tabs[replaceIdx] = tab;
          else tabs.push(tab);
          return { tabs, activeTabId: tab.id };
        }),
      openDraft: (request) =>
        set((s) => {
          const tab = { id: newId("tab"), draft: request, dirty: true };
          return { tabs: [...s.tabs, tab], activeTabId: tab.id };
        }),
      newTab: () =>
        set((s) => {
          const tab = { id: newId("tab"), draft: newRequest({ name: "Untitled request" }), dirty: false };
          return { tabs: [...s.tabs, tab], activeTabId: tab.id };
        }),
      closeTab: (tabId) =>
        set((s) => {
          const idx = s.tabs.findIndex((t) => t.id === tabId);
          if (idx < 0) return {};
          const tabs = s.tabs.filter((t) => t.id !== tabId);
          let activeTabId = s.activeTabId;
          if (s.activeTabId === tabId) activeTabId = tabs[Math.min(idx, tabs.length - 1)]?.id ?? null;
          return { tabs, activeTabId };
        }),
      closeOtherTabs: (tabId) => set((s) => ({ tabs: s.tabs.filter((t) => t.id === tabId), activeTabId: tabId })),
      setActiveTab: (tabId) => set({ activeTabId: tabId }),
      updateDraft: (tabId, fn) => set((s) => ({ tabs: s.tabs.map((t) => (t.id === tabId ? { ...t, draft: fn(t.draft), dirty: true, preview: false } : t)) })),
      pinTab: (tabId) => set((s) => ({ tabs: s.tabs.map((t) => (t.id === tabId ? { ...t, preview: false } : t)) })),
      saveTab: (tabId) => {
        const s = get();
        const tab = s.tabs.find((t) => t.id === tabId);
        if (!tab?.origin) return false;
        ensureLibraryCopy(tab.origin.collectionId);
        const col = get().collections.find((c) => c.id === tab.origin!.collectionId);
        if (!col || col.readOnly || !findItem(col.items, tab.origin.requestId)) return false;
        const saved = cloneRequest(tab.draft, true);
        saved.id = tab.origin.requestId;
        set((st) => ({
          collections: st.collections.map((c) => (c.id === col.id ? touch({ ...c, items: mapItem(c.items, saved.id, () => saved) }) : c)),
          tabs: st.tabs.map((t) => (t.id === tabId ? { ...t, dirty: false, preview: false } : t)),
        }));
        return true;
      },
      saveTabAs: (tabId, collectionId, parentId, name) => {
        const tab = get().tabs.find((t) => t.id === tabId);
        if (!tab) return;
        const saved = cloneRequest({ ...tab.draft, name }, false);
        get().addItem(collectionId, parentId, saved);
        set((s) => ({
          tabs: s.tabs.map((t) =>
            t.id === tabId
              ? { ...t, draft: { ...t.draft, id: saved.id, name }, origin: { collectionId, requestId: saved.id }, dirty: false, preview: false }
              : t,
          ),
        }));
      },

      /* ---------------- environments ---------------- */
      createEnvironment: (name, variables = []) => {
        const env = newEnvironment(name, variables);
        set((s) => ({ environments: [...s.environments, env] }));
        return env.id;
      },
      updateEnvironment: (id, patch) => set((s) => ({ environments: s.environments.map((e) => (e.id === id ? { ...e, ...patch } : e)) })),
      deleteEnvironment: (id) =>
        set((s) => ({
          environments: s.environments.filter((e) => e.id !== id),
          tokenTimers: Object.fromEntries(Object.entries(s.tokenTimers).filter(([, t]) => t.environmentId !== id)),
          activeEnvironmentId: s.activeEnvironmentId === id ? null : s.activeEnvironmentId,
        })),
      duplicateEnvironment: (id) => {
        const src = get().environments.find((e) => e.id === id);
        if (!src) return;
        const copyId = get().createEnvironment(
          `${src.name} (copy)`,
          src.variables.map((v) => ({ ...v, id: newId() })),
        );
        if (src.color) get().updateEnvironment(copyId, { color: src.color });
      },
      setActiveEnvironment: (id) => set({ activeEnvironmentId: id }),
      setGlobals: (vars) => set({ globals: vars }),
      setVariableValue: (scope, key, value, opts) => {
        const s = get();
        const envId = opts?.environmentId === undefined ? s.activeEnvironmentId : opts.environmentId;
        const hasEnv = s.environments.some((e) => e.id === envId);
        let target: VariableScope = scope;
        if (target === "environment" && !hasEnv) target = opts?.collectionId ? "collection" : "global";
        if (target === "collection") {
          ensureLibraryCopy(opts?.collectionId);
          const col = get().collections.find((c) => c.id === opts?.collectionId);
          if (!col || col.readOnly) target = hasEnv ? "environment" : "global";
        }
        if (target === "environment") {
          set((st) => ({
            environments: st.environments.map((e) => (e.id === envId ? { ...e, variables: upsertVar(e.variables, key, value, opts?.secret) } : e)),
          }));
        } else if (target === "collection") {
          set((st) => ({
            collections: st.collections.map((c) =>
              c.id === opts?.collectionId ? touch({ ...c, variables: upsertVar(c.variables, key, value, opts?.secret) }) : c,
            ),
          }));
        } else {
          set((st) => ({ globals: upsertVar(st.globals, key, value, opts?.secret) }));
        }
        return target;
      },

      /* ---------------- history ---------------- */
      addHistory: (entry) => set((s) => ({ history: [entry, ...s.history].slice(0, MAX_HISTORY) })),
      deleteHistory: (id) => set((s) => ({ history: s.history.filter((h) => h.id !== id) })),
      clearHistory: () => set({ history: [] }),

      /* ---------------- misc ---------------- */
      setToken: (key, entry) =>
        set((s) => {
          const tokens = { ...s.tokens };
          if (entry) tokens[key] = entry;
          else delete tokens[key];
          return { tokens };
        }),
      recordTokenTimer: (timer) => set((s) => ({ tokenTimers: { ...s.tokenTimers, [tokenTimerKey(timer)]: timer } })),
      clearTokenTimer: (key) =>
        set((s) => {
          const tokenTimers = { ...s.tokenTimers };
          delete tokenTimers[key];
          return { tokenTimers };
        }),
      updateSettings: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),
      nextCounter: (name) => {
        const value = (get().counters[name] ?? 0) + 1;
        set((s) => ({ counters: { ...s.counters, [name]: value } }));
        return value;
      },
      resetCounter: (name) =>
        set((s) => {
          if (name === undefined) return { counters: {} };
          const counters = { ...s.counters };
          delete counters[name];
          return { counters };
        }),
      setExpanded: (id, open) => set((s) => ({ expanded: { ...s.expanded, [id]: open } })),
      setSidebarView: (view) => set({ sidebarView: view }),
      markSeeded: () => set({ seeded: true }),
      replaceWorkspace: (data, mode) =>
        set((s) =>
          mode === "replace"
            ? { collections: data.collections, environments: data.environments, globals: data.globals, activeEnvironmentId: null, tabs: [], activeTabId: null }
            : {
                collections: [...s.collections, ...data.collections],
                environments: [...s.environments, ...data.environments],
                globals: [...s.globals, ...data.globals.filter((g) => !s.globals.some((x) => x.key === g.key))],
              },
        ),
    }),
    {
      name: "ferry-workspace",
      // the loader picks the storage key (per user in accounts mode) and then calls rehydrate()
      skipHydration: true,
      version: 1,
      storage: createJSONStorage(() => createDebouncedIdbStorage()),
      partialize: (s) => ({
        collections: s.collections,
        environments: s.environments,
        activeEnvironmentId: s.activeEnvironmentId,
        globals: s.globals,
        tabs: s.tabs,
        activeTabId: s.activeTabId,
        history: s.history,
        tokens: s.tokens,
        tokenTimers: s.tokenTimers,
        settings: s.settings,
        counters: s.counters,
        expanded: s.expanded,
        sidebarView: s.sidebarView,
        seeded: s.seeded,
      }),
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<WorkspaceState>;
        return { ...current, ...p, settings: { ...DEFAULT_SETTINGS, ...(p.settings ?? {}) } };
      },
    },
  ),
);

// counters live in the workspace, so they survive reloads and follow the account
setCounterSource({
  next: (name) => useWorkspace.getState().nextCounter(name),
  peek: (name) => (useWorkspace.getState().counters[name] ?? 0) + 1,
});

export function tokenTimerKey(t: Pick<TokenTimer, "environmentId" | "variable" | "label">): string {
  return `${t.environmentId ?? "none"}|${t.variable ?? t.label}`;
}

export function useActiveTab() {
  return useWorkspace((s) => s.tabs.find((t) => t.id === s.activeTabId));
}
