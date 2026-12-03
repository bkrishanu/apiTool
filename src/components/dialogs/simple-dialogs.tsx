"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function PromptDialog({
  title,
  label,
  initial = "",
  confirmText = "Save",
  onClose,
}: {
  title: string;
  label?: string;
  initial?: string;
  confirmText?: string;
  onClose: (v: string | null) => void;
}) {
  const [value, setValue] = React.useState(initial);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose(null)}>
      <DialogContent className="sm:max-w-md">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (value.trim()) onClose(value.trim());
          }}
          className="flex flex-col gap-4"
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            {label && <Label htmlFor="prompt-input">{label}</Label>}
            <Input id="prompt-input" autoFocus value={value} onChange={(e) => setValue(e.target.value)} onFocus={(e) => e.target.select()} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onClose(null)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!value.trim()}>
              {confirmText}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ConfirmDialog({
  title,
  description,
  confirmText = "Confirm",
  destructive,
  onClose,
}: {
  title: string;
  description?: string;
  confirmText?: string;
  destructive?: boolean;
  onClose: (v: boolean) => void;
}) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose(false)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => onClose(false)}>
            Cancel
          </Button>
          <Button variant={destructive ? "destructive" : "default"} onClick={() => onClose(true)} autoFocus>
            {confirmText}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
