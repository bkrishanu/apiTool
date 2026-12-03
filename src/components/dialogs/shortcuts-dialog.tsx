"use client";

import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Kbd, KbdGroup } from "@/components/ui/kbd";

export const SHORTCUTS: { keys: string[]; label: string }[] = [
  { keys: ["Ctrl", "Enter"], label: "Send request" },
  { keys: ["Ctrl", "S"], label: "Save request" },
  { keys: ["Ctrl", "K"], label: "Command palette" },
  { keys: ["Alt", "T"], label: "New tab" },
  { keys: ["Alt", "W"], label: "Close tab" },
  { keys: ["Ctrl", "Alt", "→ / ←"], label: "Next / previous tab" },
  { keys: ["Ctrl", "B"], label: "Toggle sidebar" },
  { keys: ["Ctrl", "Shift", "C"], label: "Copy as cURL" },
  { keys: ["Ctrl", "E"], label: "Switch environment" },
  { keys: ["?"], label: "Keyboard shortcuts" },
];

export function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts</DialogTitle>
        </DialogHeader>
        <ul className="flex flex-col divide-y text-sm">
          {SHORTCUTS.map((s) => (
            <li key={s.label} className="flex items-center justify-between py-2">
              <span>{s.label}</span>
              <KbdGroup>
                {s.keys.map((k) => (
                  <Kbd key={k}>{k}</Kbd>
                ))}
              </KbdGroup>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">On macOS use ⌘ instead of Ctrl. Alt+T / Alt+W avoid clashing with the browser’s own tab shortcuts.</p>
      </DialogContent>
    </Dialog>
  );
}
