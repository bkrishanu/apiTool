"use client";

import * as React from "react";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import { Download, LogOut, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import { downloadJson } from "@/lib/download";
import { exportWorkspace } from "@/lib/importers";
import { useWorkspace } from "@/store/workspace";
import { useSession } from "@/store/session";
import { dialogs } from "./dialog-host";

/** Link a visible label to its control: give the control an id (selects name their trigger instead). */
function withId(children: React.ReactNode, id: string): React.ReactNode {
  if (!React.isValidElement(children) || children.type === Select) return children;
  return React.cloneElement(children as React.ReactElement<{ id?: string }>, { id });
}

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  const id = React.useId();
  return (
    <div className="flex items-center justify-between gap-6">
      <div className="min-w-0">
        <Label htmlFor={id} className="text-sm">
          {label}
        </Label>
        {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
      </div>
      <div className="shrink-0">{withId(children, id)}</div>
    </div>
  );
}

export function SettingsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const settings = useWorkspace((s) => s.settings);
  const updateSettings = useWorkspace((s) => s.updateSettings);
  const { theme, setTheme } = useTheme();
  const mode = useSession((s) => s.mode);
  const accounts = mode === "accounts";

  const backup = (stripSecrets: boolean) => {
    const s = useWorkspace.getState();
    downloadJson(
      exportWorkspace({ collections: s.collections, environments: s.environments, globals: s.globals }, { stripSecrets }),
      `ferry-workspace-${new Date().toISOString().slice(0, 10)}.json`,
    );
  };

  const clearAll = async () => {
    const ok = await dialogs.confirm({
      title: accounts ? "Clear your whole workspace?" : "Delete all local data?",
      description: accounts
        ? "This removes every collection, environment, global variable, open tab and history entry from your account — on all your devices. Export a backup first if you need it."
        : "This removes every collection, environment, global variable, open tab and history entry stored in this browser. Export a backup first if you need it.",
      confirmText: "Delete everything",
      destructive: true,
    });
    if (!ok) return;
    useWorkspace.setState({
      collections: [],
      environments: [],
      globals: [],
      tabs: [],
      activeTabId: null,
      history: [],
      tokens: {},
      activeEnvironmentId: null,
      seeded: false,
    });
    toast.success("Local data cleared");
    location.reload();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Settings</DialogTitle>
          <DialogDescription>Settings are saved in this browser.</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          <Row
            label="Send requests via"
            hint="The proxy avoids browser CORS limits and shows all response headers. Direct sends from your browser (only works for CORS-enabled APIs)."
          >
            <Select value={settings.sendMode} onValueChange={(v) => updateSettings({ sendMode: v as "proxy" | "direct" })}>
              <SelectTrigger className="w-40" aria-label="Send requests via">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="proxy">Ferry proxy</SelectItem>
                <SelectItem value="direct">Browser (direct)</SelectItem>
              </SelectContent>
            </Select>
          </Row>
          <Row label="Request timeout" hint="Seconds before a request is abandoned (max 120).">
            <Input
              type="number"
              min={1}
              max={120}
              className="w-24"
              value={Math.round(settings.timeoutMs / 1000)}
              onChange={(e) => updateSettings({ timeoutMs: Math.min(120, Math.max(1, Number(e.target.value) || 30)) * 1000 })}
            />
          </Row>
          <Row label="Follow redirects">
            <Switch checked={settings.followRedirects} onCheckedChange={(v) => updateSettings({ followRedirects: v })} />
          </Row>
          <Separator />
          <Row label="Theme">
            <Select value={theme ?? "system"} onValueChange={setTheme}>
              <SelectTrigger className="w-40" aria-label="Theme">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="system">System</SelectItem>
                <SelectItem value="light">Light</SelectItem>
                <SelectItem value="dark">Dark</SelectItem>
              </SelectContent>
            </Select>
          </Row>
          <Row label="Response panel" hint="Below the request, or beside it on wide screens.">
            <Select value={settings.layout} onValueChange={(v) => updateSettings({ layout: v as "stacked" | "side-by-side" })}>
              <SelectTrigger className="w-40" aria-label="Response panel">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="stacked">Below</SelectItem>
                <SelectItem value="side-by-side">Side by side</SelectItem>
              </SelectContent>
            </Select>
          </Row>
          <Separator />
          <div className="flex flex-col gap-2">
            <Label className="text-sm">Your data</Label>
            <p className="text-xs text-muted-foreground">
              {accounts
                ? "Collections, environments (including secrets) and history are saved to your account, encrypted on the server, and available on any device you sign in on. This browser keeps a copy for speed and offline use. The proxy does not log requests."
                : "Collections, environments (including secrets) and history live only in this browser’s IndexedDB. Nothing is stored on the server; the proxy does not log requests."}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={() => backup(true)}>
                <Download /> Back up (without secrets)
              </Button>
              <Button size="sm" variant="outline" onClick={() => backup(false)}>
                <Download /> Back up (with secrets)
              </Button>
              <Button size="sm" variant="destructive" onClick={clearAll}>
                <Trash2 /> {accounts ? "Clear workspace" : "Delete all local data"}
              </Button>
            </div>
          </div>
          {mode === "password" && (
            <>
              <Separator />
              <Row label="Session" hint="This deployment is password-protected.">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={async () => {
                    await fetch("/api/auth/logout", { method: "POST" });
                    window.location.reload();
                  }}
                >
                  <LogOut /> Sign out
                </Button>
              </Row>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
