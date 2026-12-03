"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { FerryMark } from "@/components/common/ferry-logo";
import { useWorkspace } from "@/store/workspace";

function Splash() {
  return (
    <div className="flex h-dvh items-center justify-center bg-background">
      <div className="flex flex-col items-center gap-3 text-sm text-muted-foreground">
        <FerryMark className="size-10 animate-pulse" />
        Loading your workspace…
      </div>
    </div>
  );
}

// The workspace lives entirely in the browser (IndexedDB), so it is rendered client-side only.
const Workspace = dynamic(() => import("./workspace").then((m) => m.Workspace), { ssr: false, loading: Splash });

const subscribeHydration = (cb: () => void) => useWorkspace.persist.onFinishHydration(cb);

export function WorkspaceLoader() {
  const hydrated = React.useSyncExternalStore(
    subscribeHydration,
    () => useWorkspace.persist.hasHydrated(),
    () => false,
  );
  return hydrated ? <Workspace /> : <Splash />;
}
