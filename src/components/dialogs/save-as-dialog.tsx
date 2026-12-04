"use client";

import * as React from "react";
import { toast } from "sonner";
import { Folder, FolderPlus, Library } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { TreeItem } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/store/workspace";
import { dialogs } from "./dialog-host";

export type SaveTarget = { collectionId: string; folderId: string | null };
type Target = SaveTarget;

function FolderOptions({
  items,
  depth,
  collectionId,
  target,
  onPick,
}: {
  items: TreeItem[];
  depth: number;
  collectionId: string;
  target: Target | null;
  onPick: (t: Target) => void;
}) {
  return (
    <>
      {items
        .filter((i) => i.kind === "folder")
        .map((f) => (
          <React.Fragment key={f.id}>
            <button
              type="button"
              onClick={() => onPick({ collectionId, folderId: f.id })}
              className={cn(
                "flex w-full items-center gap-2 rounded px-2 py-1 text-left text-sm hover:bg-muted",
                target?.folderId === f.id && "bg-primary/10 text-primary",
              )}
              style={{ paddingLeft: 8 + depth * 14 }}
            >
              <Folder className="size-3.5 shrink-0" /> <span className="truncate">{f.name}</span>
            </button>
            {f.kind === "folder" && <FolderOptions items={f.items} depth={depth + 1} collectionId={collectionId} target={target} onPick={onPick} />}
          </React.Fragment>
        ))}
    </>
  );
}

/** Collection / folder chooser used by "Save as" and the cURL import. */
export function SaveTargetPicker({ target, onChange: setTarget, label = "Save to" }: { target: Target | null; onChange: (t: Target) => void; label?: string }) {
  const allCollections = useWorkspace((s) => s.collections);
  const collections = React.useMemo(() => allCollections.filter((c) => !c.readOnly), [allCollections]);
  const createCollection = useWorkspace((s) => s.createCollection);

  const newCollection = async () => {
    const n = await dialogs.prompt({ title: "New collection", label: "Name", initial: "My Collection", confirmText: "Create" });
    if (!n) return;
    const id = createCollection(n);
    setTarget({ collectionId: id, folderId: null });
  };

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between">
        <Label>{label}</Label>
        <Button size="xs" variant="ghost" onClick={newCollection}>
          <FolderPlus /> New collection
        </Button>
      </div>
      <div className="max-h-64 overflow-auto rounded-md border p-1">
        {collections.length === 0 && (
          <p className="px-2 py-4 text-center text-xs text-muted-foreground">You have no collections yet. Create one to save this request.</p>
        )}
        {collections.map((c) => (
          <div key={c.id}>
            <button
              type="button"
              onClick={() => setTarget({ collectionId: c.id, folderId: null })}
              className={cn(
                "flex w-full items-center gap-2 rounded px-2 py-1 text-left text-sm font-medium hover:bg-muted",
                target?.collectionId === c.id && !target.folderId && "bg-primary/10 text-primary",
              )}
            >
              <Library className="size-3.5 shrink-0" /> <span className="truncate">{c.name}</span>
            </button>
            <FolderOptions items={c.items} depth={1} collectionId={c.id} target={target?.collectionId === c.id ? target : null} onPick={setTarget} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function SaveAsDialog({ tabId, onClose }: { tabId: string; onClose: () => void }) {
  const tab = useWorkspace((s) => s.tabs.find((t) => t.id === tabId));
  const allCollections = useWorkspace((s) => s.collections);
  const collections = React.useMemo(() => allCollections.filter((c) => !c.readOnly), [allCollections]);
  const saveTabAs = useWorkspace((s) => s.saveTabAs);
  const [name, setName] = React.useState(tab?.draft.name ?? "Request");
  const [target, setTarget] = React.useState<Target | null>(collections[0] ? { collectionId: collections[0].id, folderId: null } : null);

  if (!tab) return null;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Save request</DialogTitle>
          <DialogDescription>Choose a collection or folder. Pre-loaded AEP templates are read-only, so changes are saved as your own copy.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="save-name">Request name</Label>
          <Input id="save-name" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </div>
        <SaveTargetPicker target={target} onChange={setTarget} />
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={!target || !name.trim()}
            onClick={() => {
              if (!target) return;
              saveTabAs(tabId, target.collectionId, target.folderId, name.trim());
              toast.success("Request saved");
              onClose();
            }}
          >
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
