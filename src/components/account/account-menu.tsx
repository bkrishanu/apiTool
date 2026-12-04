"use client";

import { hardNavigate } from "@/lib/navigate";
import * as React from "react";
import { toast } from "sonner";
import { AlertTriangle, Cloud, CloudOff, KeyRound, Loader2, LogOut, RefreshCw, Trash2, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { dialogs } from "@/components/dialogs/dialog-host";
import { flushSync, resolveConflict, stopSync } from "@/lib/sync";
import { cn } from "@/lib/utils";
import { useSession, type SyncStatus } from "@/store/session";
import { useWorkspace } from "@/store/workspace";
import { del as idbDel } from "idb-keyval";

const STATUS: Record<SyncStatus, { label: string; tone: string }> = {
  off: { label: "Not syncing", tone: "text-muted-foreground" },
  loading: { label: "Loading…", tone: "text-muted-foreground" },
  saved: { label: "All changes saved", tone: "text-success" },
  saving: { label: "Saving…", tone: "text-primary" },
  pending: { label: "Unsaved changes", tone: "text-warning" },
  offline: { label: "Offline — saved on this device", tone: "text-warning" },
  conflict: { label: "Changed on another device", tone: "text-destructive" },
  error: { label: "Couldn't save", tone: "text-destructive" },
};

function StatusIcon({ status, className }: { status: SyncStatus; className?: string }) {
  if (status === "saving" || status === "loading") return <Loader2 className={cn("animate-spin", className)} />;
  if (status === "offline") return <CloudOff className={className} />;
  if (status === "conflict" || status === "error") return <AlertTriangle className={className} />;
  return <Cloud className={className} />;
}

async function post(url: string, method: string, body: unknown) {
  try {
    const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return (await res.json()) as { ok: boolean; error?: string };
  } catch {
    return { ok: false, error: "Could not reach the server." };
  }
}

/** Remove this user's local copy (on sign-out / account deletion). */
async function clearLocalCopy(userId: string) {
  stopSync();
  await useWorkspace.persist.clearStorage();
  await idbDel(`ferry-workspace:${userId}`).catch(() => undefined);
  try {
    localStorage.removeItem(`ferry-sync:${userId}`);
    localStorage.removeItem("ferry:last-user");
  } catch {
    /* storage unavailable */
  }
}

function ChangePasswordDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [current, setCurrent] = React.useState("");
  const [next, setNext] = React.useState("");
  const [confirm, setConfirm] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const reset = () => {
    setCurrent("");
    setNext("");
    setConfirm("");
    setError(null);
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) {
          reset();
          onClose();
        }
      }}
    >
      <DialogContent className="sm:max-w-md">
        <form
          className="flex flex-col gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (next !== confirm) return setError("The new passwords don't match.");
            setBusy(true);
            const res = await post("/api/auth/password", "POST", { currentPassword: current, newPassword: next });
            setBusy(false);
            if (!res.ok) return setError(res.error ?? "Couldn't change the password.");
            toast.success("Password changed. Other devices have been signed out.");
            reset();
            onClose();
          }}
        >
          <DialogHeader>
            <DialogTitle>Change password</DialogTitle>
            <DialogDescription>Other devices will be signed out and need the new password.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="cp-current">Current password</Label>
            <Input id="cp-current" type="password" autoComplete="current-password" autoFocus value={current} onChange={(e) => setCurrent(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="cp-new">New password</Label>
            <Input id="cp-new" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="cp-confirm">Confirm new password</Label>
            <Input id="cp-confirm" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          </div>
          {error && <p className="text-xs text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !current || !next || !confirm}>
              {busy && <Loader2 className="animate-spin" />} Change password
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function DeleteAccountDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const user = useSession((s) => s.user);
  const [password, setPassword] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form
          className="flex flex-col gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            const res = await post("/api/auth/account", "DELETE", { password });
            setBusy(false);
            if (!res.ok) return setError(res.error ?? "Couldn't delete the account.");
            if (user) await clearLocalCopy(user.id);
            hardNavigate("/login");
          }}
        >
          <DialogHeader>
            <DialogTitle>Delete your account?</DialogTitle>
            <DialogDescription>
              This permanently deletes <strong>{user?.username}</strong> and everything saved to it: collections, environments, secrets and history. Export a
              backup first (Settings → Back up) if you might need it.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="del-password">Password</Label>
            <Input id="del-password" type="password" autoComplete="current-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
          {error && <p className="text-xs text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive" disabled={busy || !password}>
              {busy && <Loader2 className="animate-spin" />} Delete account
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Shown when this device and another one both changed the workspace. */
export function SyncConflictDialog() {
  const conflict = useSession((s) => s.conflict);
  if (!conflict) return null;
  const when = conflict.updatedAt ? new Date(conflict.updatedAt).toLocaleString() : "recently";
  return (
    <Dialog open onOpenChange={() => undefined}>
      <DialogContent className="sm:max-w-lg" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <AlertTriangle className="size-4 text-warning" /> Your workspace changed on another device
          </DialogTitle>
          <DialogDescription>
            It was saved from another device at {when}, and this device also has changes that aren&apos;t saved yet. Choose which copy to keep — the other one
            is replaced.
          </DialogDescription>
        </DialogHeader>
        <p className="rounded-md border bg-muted/30 p-2.5 text-xs text-muted-foreground">
          Not sure? Keep the other device&apos;s copy, or first back up this one with Settings → Back up (with secrets) after choosing &quot;Keep this
          device&quot;.
        </p>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => void resolveConflict("server")}>
            Use the other device&apos;s copy
          </Button>
          <Button onClick={() => void resolveConflict("local")}>Keep this device&apos;s changes</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function AccountMenu() {
  const user = useSession((s) => s.user);
  const status = useSession((s) => s.syncStatus);
  const syncError = useSession((s) => s.syncError);
  const lastSavedAt = useSession((s) => s.lastSavedAt);
  const [pw, setPw] = React.useState(false);
  const [del, setDel] = React.useState(false);
  if (!user) return null;
  const info = STATUS[status];

  const signOut = async () => {
    await flushSync();
    const s = useSession.getState().syncStatus;
    if (s === "pending" || s === "offline" || s === "error") {
      const ok = await dialogs.confirm({
        title: "Some changes aren't saved to your account",
        description: "They couldn't be uploaded (you may be offline). If you sign out now, those changes are lost.",
        confirmText: "Sign out anyway",
        destructive: true,
      });
      if (!ok) return;
    }
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    await clearLocalCopy(user.id);
    hardNavigate("/login");
  };

  return (
    <>
      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="gap-1.5 px-2" aria-label={`Account: ${user.username} — ${info.label}`}>
                <span className="relative flex size-6 items-center justify-center rounded-full bg-primary/12 text-[11px] font-semibold text-primary uppercase">
                  {user.username.slice(0, 1)}
                  <StatusIcon status={status} className={cn("absolute -right-1 -bottom-1 size-3 rounded-full bg-background", info.tone)} />
                </span>
                <span className="hidden max-w-28 truncate text-xs xl:inline">{user.username}</span>
              </Button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent>{info.label}</TooltipContent>
        </Tooltip>
        <DropdownMenuContent align="end" className="w-64">
          <DropdownMenuLabel className="flex items-center gap-2">
            <UserRound className="size-4 text-muted-foreground" />
            <span className="truncate">{user.username}</span>
          </DropdownMenuLabel>
          <div className="px-2 pb-2 text-xs">
            <div className={cn("flex items-center gap-1.5", info.tone)}>
              <StatusIcon status={status} className="size-3.5" /> {info.label}
            </div>
            {syncError && <p className="mt-1 text-muted-foreground">{syncError}</p>}
            {lastSavedAt && status === "saved" && <p className="mt-0.5 text-muted-foreground">Last saved {new Date(lastSavedAt).toLocaleTimeString()}</p>}
          </div>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={async () => {
              await flushSync();
              toast.success(useSession.getState().syncStatus === "saved" ? "Saved to your account" : "Couldn't save right now — will retry");
            }}
          >
            <RefreshCw /> Save now
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setPw(true)}>
            <KeyRound /> Change password…
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void signOut()}>
            <LogOut /> Sign out
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => setDel(true)}>
            <Trash2 /> Delete account…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ChangePasswordDialog open={pw} onClose={() => setPw(false)} />
      <DeleteAccountDialog open={del} onClose={() => setDel(false)} />
    </>
  );
}
