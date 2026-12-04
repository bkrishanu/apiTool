"use client";

import { hardNavigate } from "@/lib/navigate";
import * as React from "react";
import dynamic from "next/dynamic";
import { CloudUpload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FerryMark } from "@/components/common/ferry-logo";
import { startSync } from "@/lib/sync";
import { fetchAuthStatus, useSession, type SessionUser } from "@/store/session";
import { useWorkspace } from "@/store/workspace";

function Splash({ text = "Loading your workspace…" }: { text?: string }) {
  return (
    <div className="flex h-dvh items-center justify-center bg-background">
      <div className="flex flex-col items-center gap-3 text-sm text-muted-foreground">
        <FerryMark className="size-10 animate-pulse" />
        {text}
      </div>
    </div>
  );
}

// The workspace runs entirely in the browser (IndexedDB + optional account sync), so client-side only.
const Workspace = dynamic(() => import("./workspace").then((m) => m.Workspace), { ssr: false, loading: () => <Splash /> });

const LAST_USER_KEY = "ferry:last-user";

function rememberUser(u: SessionUser | null) {
  try {
    if (u) localStorage.setItem(LAST_USER_KEY, JSON.stringify(u));
    else localStorage.removeItem(LAST_USER_KEY);
  } catch {
    /* storage unavailable */
  }
}

function lastUser(): SessionUser | null {
  try {
    const raw = localStorage.getItem(LAST_USER_KEY);
    return raw ? (JSON.parse(raw) as SessionUser) : null;
  } catch {
    return null;
  }
}

/** Point the store at this user's local copy and load it. */
async function hydrateFor(userId: string | null) {
  useWorkspace.persist.setOptions({ name: userId ? `ferry-workspace:${userId}` : "ferry-workspace" });
  await useWorkspace.persist.rehydrate();
}

export function WorkspaceLoader() {
  const [phase, setPhase] = React.useState<"loading" | "syncing" | "ready">("loading");
  const [askMigrate, setAskMigrate] = React.useState<((v: boolean) => void) | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      let status;
      try {
        status = await fetchAuthStatus();
      } catch {
        status = null;
      }
      if (cancelled) return;

      // Offline (or the server is unreachable): open the last signed-in user's local copy.
      if (!status) {
        const user = lastUser();
        useSession.getState().set({ mode: user ? "accounts" : "open", user, syncStatus: user ? "offline" : "off" });
        await hydrateFor(user?.id ?? null);
        if (!cancelled) setPhase("ready");
        return;
      }

      useSession.getState().set({ mode: status.mode, user: status.user ?? null });
      if (status.mode !== "accounts") {
        await hydrateFor(null);
        if (!cancelled) setPhase("ready");
        return;
      }
      if (!status.user) {
        hardNavigate("/login");
        return;
      }
      rememberUser(status.user);
      await hydrateFor(status.user.id);
      if (cancelled) return;
      setPhase("syncing");
      await startSync(status.user.id, () => new Promise<boolean>((resolve) => setAskMigrate(() => resolve)));
      if (!cancelled) setPhase("ready");
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (askMigrate) {
    const answer = (v: boolean) => {
      askMigrate(v);
      setAskMigrate(null);
    };
    return (
      <div className="flex h-dvh items-center justify-center bg-muted/30 p-4">
        <div className="w-full max-w-md rounded-xl border bg-background p-6 shadow-sm">
          <CloudUpload className="size-6 text-primary" />
          <h1 className="mt-3 text-base font-semibold">Move this browser&apos;s work into your account?</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            This browser has collections, environments or history from before you signed in. Move them into your account so they&apos;re available on your other
            devices too?
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="outline" onClick={() => answer(false)}>
              Start fresh
            </Button>
            <Button onClick={() => answer(true)}>Move into my account</Button>
          </div>
        </div>
      </div>
    );
  }

  if (phase === "loading") return <Splash />;
  if (phase === "syncing") return <Splash text="Syncing your workspace…" />;
  return <Workspace />;
}

export { rememberUser };
