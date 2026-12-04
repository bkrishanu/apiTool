"use client";

import * as React from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { MethodBadge } from "@/components/common/method-badge";
import { parseCurl } from "@/lib/curl";
import type { RequestItem } from "@/lib/types";
import { useWorkspace } from "@/store/workspace";
import { SaveTargetPicker, type SaveTarget } from "./save-as-dialog";

function tryParse(text: string): { request?: RequestItem; error?: string } {
  if (!text.trim()) return {};
  try {
    return { request: parseCurl(text) };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export function ImportCurlDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const openDraft = useWorkspace((s) => s.openDraft);
  const [text, setText] = React.useState("");
  const [name, setName] = React.useState("");
  const [destination, setDestination] = React.useState<"tab" | "collection">("tab");
  const [target, setTarget] = React.useState<SaveTarget | null>(null);
  const [submitted, setSubmitted] = React.useState(false);

  const parsed = React.useMemo(() => tryParse(text), [text]);
  const suggestedName = parsed.request?.name ?? "Imported request";

  const reset = () => {
    setText("");
    setName("");
    setSubmitted(false);
  };

  const submit = () => {
    setSubmitted(true);
    if (!parsed.request) return;
    const req: RequestItem = { ...parsed.request, name: name.trim() || suggestedName };
    if (destination === "collection") {
      if (!target) return;
      const ws = useWorkspace.getState();
      ws.addItem(target.collectionId, target.folderId, req);
      ws.openRequest(target.collectionId, req);
      const col = ws.collections.find((c) => c.id === target.collectionId);
      toast.success(`Saved “${req.name}”${col ? ` to ${col.name}` : ""}`);
    } else {
      openDraft(req);
      toast.success("Request created from cURL");
    }
    reset();
    onClose();
  };

  const error = submitted || text.length > 12 ? parsed.error : undefined;

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) {
          setSubmitted(false);
          onClose();
        }
      }}
    >
      {/* fixed height with a scrolling middle: a long command never pushes the buttons off screen */}
      <DialogContent className="flex max-h-[90dvh] flex-col gap-3 sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Import from cURL</DialogTitle>
          <DialogDescription>
            Paste a cURL command (bash or cmd style). Method, URL, headers, body, form fields and basic auth are recognised.
          </DialogDescription>
        </DialogHeader>

        <div className="-mx-1 flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-1">
          <Textarea
            autoFocus
            aria-label="cURL command"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={`curl -X POST 'https://api.example.com/items' \\\n  -H 'Content-Type: application/json' \\\n  --data-raw '{"name":"demo"}'`}
            className="h-48 max-h-[38dvh] min-h-32 shrink-0 resize-y overflow-auto font-mono text-xs field-sizing-fixed [overflow-wrap:anywhere] break-all"
            spellCheck={false}
          />
          {error && <p className="text-xs text-destructive">{error}</p>}
          {parsed.request && (
            <div className="flex min-w-0 items-center gap-2 rounded-md border bg-muted/30 px-2.5 py-1.5 text-xs" data-curl-preview>
              <MethodBadge method={parsed.request.method} />
              <span className="min-w-0 flex-1 truncate font-mono" title={parsed.request.url}>
                {parsed.request.url}
              </span>
              <span className="shrink-0 text-muted-foreground">
                {parsed.request.headers.length} header{parsed.request.headers.length === 1 ? "" : "s"}
                {parsed.request.body.mode !== "none" ? " · body" : ""}
              </span>
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="curl-name">Request name</Label>
            <Input id="curl-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={suggestedName} />
          </div>

          <div role="radiogroup" aria-label="Where to put the request" className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            <label className="flex cursor-pointer items-center gap-1.5">
              <input type="radio" name="curl-destination" className="accent-primary" checked={destination === "tab"} onChange={() => setDestination("tab")} />
              Open in a new tab (unsaved)
            </label>
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="radio"
                name="curl-destination"
                className="accent-primary"
                checked={destination === "collection"}
                onChange={() => setDestination("collection")}
              />
              Save to a collection
            </label>
          </div>
          {destination === "collection" && <SaveTargetPicker target={target} onChange={setTarget} label="Collection or folder" />}
          {destination === "collection" && submitted && !target && <p className="text-xs text-destructive">Choose a collection or folder.</p>}
        </div>

        <DialogFooter className="shrink-0">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!parsed.request || (destination === "collection" && !target)}>
            {destination === "collection" ? "Import and save" : "Import"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
