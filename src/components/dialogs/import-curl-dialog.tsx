"use client";

import * as React from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { parseCurl } from "@/lib/curl";
import { useWorkspace } from "@/store/workspace";

export function ImportCurlDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const openDraft = useWorkspace((s) => s.openDraft);
  const [text, setText] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);

  const submit = () => {
    try {
      const req = parseCurl(text);
      openDraft(req);
      toast.success("Request created from cURL");
      setText("");
      setError(null);
      onClose();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Import from cURL</DialogTitle>
          <DialogDescription>
            Paste a cURL command (bash or cmd style). Method, URL, headers, body, form fields and basic auth are recognised.
          </DialogDescription>
        </DialogHeader>
        <Textarea
          autoFocus
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setError(null);
          }}
          placeholder={`curl -X POST 'https://api.example.com/items' \\\n  -H 'Content-Type: application/json' \\\n  --data-raw '{"name":"demo"}'`}
          className="min-h-48 font-mono text-xs"
          spellCheck={false}
        />
        {error && <p className="text-xs text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!text.trim()}>
            Import
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
