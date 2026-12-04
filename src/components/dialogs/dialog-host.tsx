"use client";

import { create } from "zustand";
import { PromptDialog, ConfirmDialog } from "./simple-dialogs";
import { SaveAsDialog } from "./save-as-dialog";
import { ImportDialog, type ImportTab } from "./import-dialog";
import { NewEnvironmentDialog } from "./new-environment-dialog";
import { EnvironmentDialog } from "./environment-dialog";
import { CollectionDialog } from "./collection-dialog";
import { FolderDialog } from "./folder-dialog";
import { SettingsDialog } from "./settings-dialog";
import { ShortcutsDialog } from "./shortcuts-dialog";
import { CodeSnippetDialog } from "./code-snippet-dialog";
import { RunnerDialog } from "@/components/runner/runner-dialog";
import { useRuntime } from "@/store/runtime";
import { SyncConflictDialog } from "@/components/account/account-menu";

type PromptState = { title: string; label?: string; initial?: string; confirmText?: string; resolve: (v: string | null) => void };
type ConfirmState = { title: string; description?: string; confirmText?: string; destructive?: boolean; resolve: (v: boolean) => void };

interface DialogState {
  prompt: PromptState | null;
  confirm: ConfirmState | null;
  saveAsTabId: string | null;
  /** The Import dialog is open, on this tab. */
  importTab: ImportTab | null;
  newEnvironmentOpen: boolean;
  environmentId: string | null | "globals";
  collectionId: string | null;
  folder: { collectionId: string; folderId: string } | null;
  settingsOpen: boolean;
  shortcutsOpen: boolean;
  snippetTabId: string | null;
  runner: { collectionId: string; folderId?: string } | null;
}

export const useDialogState = create<DialogState>()(() => ({
  prompt: null,
  confirm: null,
  saveAsTabId: null,
  importTab: null,
  newEnvironmentOpen: false,
  environmentId: null,
  collectionId: null,
  folder: null,
  settingsOpen: false,
  shortcutsOpen: false,
  snippetTabId: null,
  runner: null,
}));

const set = useDialogState.setState;

export const dialogs = {
  prompt: (opts: Omit<PromptState, "resolve">) => new Promise<string | null>((resolve) => set({ prompt: { ...opts, resolve } })),
  confirm: (opts: Omit<ConfirmState, "resolve">) => new Promise<boolean>((resolve) => set({ confirm: { ...opts, resolve } })),
  saveAs: (tabId: string) => set({ saveAsTabId: tabId }),
  /** The Import dialog on its cURL tab. */
  importCurl: () => set({ importTab: "curl" }),
  /** The one Import dialog: files, URLs, JSON, OpenAPI, Postman, environments, backups and cURL. */
  import: () => set({ importTab: "data" }),
  /** The one place environments are created from (blank, AEP template or import). */
  newEnvironment: () => set({ newEnvironmentOpen: true }),
  environment: (id: string | "globals") => set({ environmentId: id }),
  collection: (id: string) => set({ collectionId: id }),
  folder: (collectionId: string, folderId: string) => set({ folder: { collectionId, folderId } }),
  settings: () => set({ settingsOpen: true }),
  shortcuts: () => set({ shortcutsOpen: true }),
  codeSnippet: (tabId: string) => set({ snippetTabId: tabId }),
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
      {s.importTab && <ImportDialog open initialTab={s.importTab} onClose={() => set({ importTab: null })} />}
      {s.newEnvironmentOpen && (
        <NewEnvironmentDialog
          onClose={() => set({ newEnvironmentOpen: false })}
          onCreated={(id) => set({ newEnvironmentOpen: false, environmentId: id })}
          onImport={() => set({ newEnvironmentOpen: false, importTab: "data" })}
        />
      )}
      {s.environmentId && <EnvironmentDialog id={s.environmentId} onClose={() => set({ environmentId: null })} />}
      {s.collectionId && <CollectionDialog id={s.collectionId} onClose={() => set({ collectionId: null })} />}
      {s.folder && <FolderDialog {...s.folder} onClose={() => set({ folder: null })} />}
      <SettingsDialog open={s.settingsOpen} onClose={() => set({ settingsOpen: false })} />
      <ShortcutsDialog open={s.shortcutsOpen} onClose={() => set({ shortcutsOpen: false })} />
      {s.snippetTabId && <CodeSnippetDialog tabId={s.snippetTabId} onClose={() => set({ snippetTabId: null })} />}
      {s.runner && <RunnerDialog {...s.runner} onClose={() => set({ runner: null })} />}
      <SyncConflictDialog />
    </>
  );
}
