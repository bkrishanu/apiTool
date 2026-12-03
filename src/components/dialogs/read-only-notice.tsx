"use client";

import { GitFork, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { forkCollection } from "@/components/sidebar/fork";
import type { Collection } from "@/lib/types";

/** Banner for pre-loaded (read-only) AEP templates, with a one-click fork. */
export function ReadOnlyNotice({ collection, onForked }: { collection: Collection; onForked?: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-md border border-primary/25 bg-primary/5 px-3 py-2 text-xs">
      <Lock className="size-3.5 shrink-0 text-primary" />
      <span className="min-w-0 flex-1 text-foreground/80">
        This is a pre-loaded AEP template, so its settings are read-only. Fork it to get an editable copy in <strong>My collections</strong>.
      </span>
      <Button
        size="xs"
        onClick={() => {
          forkCollection(collection);
          onForked?.();
        }}
      >
        <GitFork /> Fork to edit
      </Button>
    </div>
  );
}
