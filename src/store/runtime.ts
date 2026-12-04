"use client";

import { create } from "zustand";
import type { Collection, ExecResult } from "@/lib/types";

export interface AepIndexEntry {
  id: string;
  slug: string;
  name: string;
  description: string;
  requestCount: number;
  file: string;
  docsUrl: string;
}

export interface AepIndex {
  generatedAt: string;
  source: string;
  collections: AepIndexEntry[];
}

export interface TabResponse {
  loading: boolean;
  phase?: string;
  result?: ExecResult;
  error?: { title: string; message: string };
  abort?: AbortController;
  notes?: string[];
}

interface RuntimeState {
  responses: Record<string, TabResponse>;
  aepIndex: AepIndex | null;
  aepIndexError: string | null;
  aepCollections: Record<string, Collection>;
  aepLoading: Record<string, boolean>;
  commandOpen: boolean;
  setResponse: (tabId: string, r: TabResponse) => void;
  clearResponse: (tabId: string) => void;
  loadAepIndex: () => Promise<AepIndex | null>;
  loadAepCollection: (id: string) => Promise<Collection | undefined>;
  setCommandOpen: (open: boolean) => void;
}

let indexPromise: Promise<AepIndex | null> | null = null;
const collectionPromises = new Map<string, Promise<Collection | undefined>>();

export const useRuntime = create<RuntimeState>()((set, get) => ({
  responses: {},
  aepIndex: null,
  aepIndexError: null,
  aepCollections: {},
  aepLoading: {},
  commandOpen: false,
  setResponse: (tabId, r) => set((s) => ({ responses: { ...s.responses, [tabId]: r } })),
  clearResponse: (tabId) =>
    set((s) => {
      const responses = { ...s.responses };
      delete responses[tabId];
      return { responses };
    }),
  loadAepIndex: () => {
    if (get().aepIndex) return Promise.resolve(get().aepIndex);
    indexPromise ??= fetch("/aep/index.json")
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const idx = (await res.json()) as AepIndex;
        set({ aepIndex: idx, aepIndexError: null });
        return idx;
      })
      .catch((e: Error) => {
        indexPromise = null;
        set({ aepIndexError: e.message });
        return null;
      });
    return indexPromise;
  },
  loadAepCollection: async (id) => {
    const cached = get().aepCollections[id];
    if (cached) return cached;
    const existing = collectionPromises.get(id);
    if (existing) return existing;
    const p = (async () => {
      const idx = await get().loadAepIndex();
      const entry = idx?.collections.find((c) => c.id === id);
      if (!entry) return undefined;
      set((s) => ({ aepLoading: { ...s.aepLoading, [id]: true } }));
      try {
        const res = await fetch(`/aep/${entry.file}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const col = (await res.json()) as Collection;
        // library collections are editable per user (copy-on-write, see ensureLibraryCopy in the workspace store)
        delete col.readOnly;
        col.library = true;
        set((s) => ({ aepCollections: { ...s.aepCollections, [id]: col } }));
        return col;
      } catch {
        collectionPromises.delete(id);
        return undefined;
      } finally {
        set((s) => ({ aepLoading: { ...s.aepLoading, [id]: false } }));
      }
    })();
    collectionPromises.set(id, p);
    return p;
  },
  setCommandOpen: (open) => set({ commandOpen: open }),
}));
