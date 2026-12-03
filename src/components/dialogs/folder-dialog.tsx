"use client";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ReadOnlyNotice } from "./read-only-notice";
import { AuthEditor } from "@/components/request/auth-editor";
import { useVarMap } from "@/hooks/use-vars";
import { resolveEffectiveAuth } from "@/lib/prepare";
import { findAncestors, findItem } from "@/lib/tree";
import type { FolderItem } from "@/lib/types";
import { useRuntime } from "@/store/runtime";
import { useWorkspace } from "@/store/workspace";
import { newRequest } from "@/lib/factories";
import { dialogs } from "./dialog-host";

export function FolderDialog({ collectionId, folderId, onClose }: { collectionId: string; folderId: string; onClose: () => void }) {
  const userCol = useWorkspace((s) => s.collections.find((c) => c.id === collectionId));
  const aepCol = useRuntime((s) => s.aepCollections[collectionId]);
  const updateItem = useWorkspace((s) => s.updateItem);
  const vars = useVarMap(collectionId);
  const col = userCol ?? aepCol;
  const folder = col ? (findItem(col.items, folderId) as FolderItem | undefined) : undefined;
  if (!col || !folder || folder.kind !== "folder") return null;
  const ro = !!col.readOnly;
  const set = (patch: Partial<FolderItem>) => updateItem(collectionId, folderId, (it) => ({ ...(it as FolderItem), ...patch }));
  const ancestors = findAncestors(col.items, folderId) ?? [];
  const inherited = resolveEffectiveAuth(newRequest(), ancestors, col);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Folder settings</DialogTitle>
          <DialogDescription>Requests in this folder inherit its authorization unless they set their own.</DialogDescription>
        </DialogHeader>
        {ro && <ReadOnlyNotice collection={col} onForked={onClose} />}
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="folder-name">Name</Label>
          <Input id="folder-name" value={folder.name} readOnly={ro} onChange={(e) => set({ name: e.target.value })} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="folder-desc">Description</Label>
          <Textarea id="folder-desc" value={folder.description ?? ""} readOnly={ro} onChange={(e) => set({ description: e.target.value })} />
        </div>
        <div className="flex flex-col gap-2">
          <Label>Authorization</Label>
          <AuthEditor
            auth={folder.auth}
            onChange={(auth) => set({ auth })}
            vars={vars}
            collection={col}
            inheritedFrom={inherited}
            readOnly={ro}
            onOpenSource={() =>
              inherited.level === "folder" && inherited.folderId ? dialogs.folder(collectionId, inherited.folderId) : dialogs.collection(collectionId)
            }
          />
        </div>
        <DialogFooter>
          <Button onClick={onClose}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
