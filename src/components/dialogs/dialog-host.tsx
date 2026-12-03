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
    </>
  );
}
