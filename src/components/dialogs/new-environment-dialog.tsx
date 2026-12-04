"use client";

import * as React from "react";
import { FileJson, Layers, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createAepEnvironment } from "@/lib/aep-client";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/store/workspace";

type Start = "blank" | "aep" | "import";

const STARTS: { id: Start; title: string; hint: string; icon: React.ComponentType<{ className?: string }>; defaultName?: string }[] = [
  { id: "blank", title: "Blank", hint: "Start with no variables", icon: Plus, defaultName: "New Environment" },
  { id: "aep", title: "AEP template", hint: "Client ID, secret, org, sandbox… for a Developer Console project", icon: Layers, defaultName: "AEP – Project B" },
  { id: "import", title: "Import", hint: "From a file, a URL or pasted JSON (Postman, Adobe Console…)", icon: FileJson },
];

/**
 * The one place an environment is created from: blank, from the AEP template, or imported.
 * Every "New environment" entry point (top bar, environment switcher, sidebar, command palette) opens this.
 */
export function NewEnvironmentDialog({ onClose, onCreated, onImport }: { onClose: () => void; onCreated: (id: string) => void; onImport: () => void }) {
  const [start, setStart] = React.useState<Start>("blank");
  const [name, setName] = React.useState(STARTS[0].defaultName!);
  const [touched, setTouched] = React.useState(false);

  const choose = (s: Start) => {
    setStart(s);
    const d = STARTS.find((x) => x.id === s)?.defaultName;
    if (d && !touched) setName(d);
  };

  const submit = () => {
    if (start === "import") return onImport();
    if (!name.trim()) return;
    const ws = useWorkspace.getState();
    if (start === "aep") {
      const id = createAepEnvironment(name);
      ws.setActiveEnvironment(id);
      onCreated(id);
    } else {
      onCreated(ws.createEnvironment(name.trim()));
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <DialogHeader>
            <DialogTitle>New environment</DialogTitle>
            <DialogDescription>Environments hold the variables ({"{{NAME}}"}) your requests use, e.g. one per sandbox or project.</DialogDescription>
          </DialogHeader>
          <div role="radiogroup" aria-label="Start from" className="grid gap-2 sm:grid-cols-3">
            {STARTS.map((s) => (
              <label
                key={s.id}
                className={cn(
                  "flex cursor-pointer flex-col gap-1 rounded-lg border p-2.5 text-xs transition-colors hover:bg-muted/50",
                  start === s.id && "border-primary bg-primary/5 ring-1 ring-primary",
                )}
              >
                <input type="radio" name="env-start" className="sr-only" checked={start === s.id} onChange={() => choose(s.id)} />
                <span className="flex items-center gap-1.5 text-sm font-medium">
                  <s.icon className="size-4 text-primary" /> {s.title}
                </span>
                <span className="text-muted-foreground">{s.hint}</span>
              </label>
            ))}
          </div>
          {start !== "import" && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="new-env-name">Name</Label>
              <Input
                id="new-env-name"
                autoFocus
                value={name}
                onFocus={(e) => e.target.select()}
                onChange={(e) => {
                  setName(e.target.value);
                  setTouched(true);
                }}
              />
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={start !== "import" && !name.trim()}>
              {start === "import" ? "Continue" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
