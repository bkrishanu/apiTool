"use client";

import { create } from "zustand";
import { PromptDialog, ConfirmDialog } from "./simple-dialogs";
import { SaveAsDialog } from "./save-as-dialog";
import { ImportCurlDialog } from "./import-curl-dialog";
import { ImportDialog } from "./import-dialog";
import { EnvironmentDialog } from "./environment-dialog";
import { CollectionDialog } from "./collection-dialog";
import { FolderDialog } from "./folder-dialog";
import { SettingsDialog } from "./settings-dialog";
import { ShortcutsDialog } from "./shortcuts-dialog";
import { CodeSnippetDialog } from "./code-snippet-dialog";
import { QueryServiceDialog } from "@/components/aep/query-service-dialog";
import { SchemaBrowserDialog } from "@/components/aep/schema-browser-dialog";
import { RunnerDialog } from "@/components/runner/runner-dialog";
import { useRuntime } from "@/store/runtime";
import { SyncConflictDialog } from "@/components/account/account-menu";

type PromptState = { title: string; label?: string; initial?: string; confirmText?: string; resolve: (v: string | null) => void };
type ConfirmState = { title: string; description?: string; confirmText?: string; destructive?: boolean; resolve: (v: boolean) => void };

interface DialogState {
  prompt: PromptState | null;
  confirm: ConfirmState | null;
  saveAsTabId: string | null;
  importCurlOpen: boolean;
  importOpen: boolean;
  environmentId: string | null | "globals";
  collectionId: string | null;
  folder: { collectionId: string; folderId: string } | null;
  settingsOpen: boolean;
  shortcutsOpen: boolean;
  snippetTabId: string | null;
  queryServiceOpen: boolean;
  schemaBrowserOpen: boolean;
  runner: { collectionId: string; folderId?: string } | null;
}

export const useDialogState = create<DialogState>()(() => ({
  prompt: null,
  confirm: null,
  saveAsTabId: null,
  importCurlOpen: false,
  importOpen: false,
  environmentId: null,
  collectionId: null,
  folder: null,
  settingsOpen: false,
  shortcutsOpen: false,
  snippetTabId: null,
  queryServiceOpen: false,
  schemaBrowserOpen: false,
  runner: null,
}));

const set = useDialogState.setState;

export const dialogs = {
  prompt: (opts: Omit<PromptState, "resolve">) => new Promise<string | null>((resolve) => set({ prompt: { ...opts, resolve } })),
  confirm: (opts: Omit<ConfirmState, "resolve">) => new Promise<boolean>((resolve) => set({ confirm: { ...opts, resolve } })),
  saveAs: (tabId: string) => set({ saveAsTabId: tabId }),
  importCurl: () => set({ importCurlOpen: true }),
  import: () => set({ importOpen: true }),
  environment: (id: string | "globals") => set({ environmentId: id }),
  collection: (id: string) => set({ collectionId: id }),
  folder: (collectionId: string, folderId: string) => set({ folder: { collectionId, folderId } }),
  settings: () => set({ settingsOpen: true }),
  shortcuts: () => set({ shortcutsOpen: true }),
  codeSnippet: (tabId: string) => set({ snippetTabId: tabId }),
  queryService: () => set({ queryServiceOpen: true }),
  schemaBrowser: () => set({ schemaBrowserOpen: true }),
  /** Open the collection runner (loads pre-loaded AEP collections first). */
  runner: async (collectionId: string, folderId?: string) => {
    await useRuntime
      .getState()
      .loadAepCollection(collectionId)
      .catch(() => undefined);
    set({ runner: { collectionId, folderId } });
  },
};

export function useDialogs() {
  return dialogs;
}

export function DialogHost() {
  const s = useDialogState();
  return (
    <>
      {s.prompt && (
        <PromptDialog
          {...s.prompt}
          onClose={(v) => {
            s.prompt?.resolve(v);
            set({ prompt: null });
          }}
        />
      )}
      {s.confirm && (
        <ConfirmDialog
          {...s.confirm}
          onClose={(v) => {
            s.confirm?.resolve(v);
            set({ confirm: null });
          }}
        />
      )}
      {s.saveAsTabId && <SaveAsDialog tabId={s.saveAsTabId} onClose={() => set({ saveAsTabId: null })} />}
      <ImportCurlDialog open={s.importCurlOpen} onClose={() => set({ importCurlOpen: false })} />
      <ImportDialog open={s.importOpen} onClose={() => set({ importOpen: false })} />
      {s.environmentId && <EnvironmentDialog id={s.environmentId} onClose={() => set({ environmentId: null })} />}
      {s.collectionId && <CollectionDialog id={s.collectionId} onClose={() => set({ collectionId: null })} />}
      {s.folder && <FolderDialog {...s.folder} onClose={() => set({ folder: null })} />}
      <SettingsDialog open={s.settingsOpen} onClose={() => set({ settingsOpen: false })} />
      <ShortcutsDialog open={s.shortcutsOpen} onClose={() => set({ shortcutsOpen: false })} />
      {s.snippetTabId && <CodeSnippetDialog tabId={s.snippetTabId} onClose={() => set({ snippetTabId: null })} />}
      <QueryServiceDialog open={s.queryServiceOpen} onClose={() => set({ queryServiceOpen: false })} />
      <SchemaBrowserDialog open={s.schemaBrowserOpen} onClose={() => set({ schemaBrowserOpen: false })} />
      {s.runner && <RunnerDialog {...s.runner} onClose={() => set({ runner: null })} />}
      <SyncConflictDialog />
    </>
  );
}
