"use client";

import { toast } from "sonner";
import { newCollection } from "@/lib/factories";
import { newId } from "@/lib/id";
import { cloneTree } from "@/lib/tree";
import type { Collection } from "@/lib/types";
import { useWorkspace } from "@/store/workspace";

/** Copy a read-only template collection into the user's editable collections. */
export function forkCollection(template: Collection) {
  const copy = newCollection(template.name, {
    description: template.description,
    auth: structuredClone(template.auth),
    headers: template.headers.map((h) => ({ ...h, id: newId() })),
    variables: template.variables.map((v) => ({ ...v, id: newId() })),
    items: cloneTree(template.items),
    source: template.source,
  });
  if (useWorkspace.getState().collections.some((c) => c.name === copy.name)) copy.name = `${copy.name} (fork)`;
  useWorkspace.getState().addCollection(copy);
  toast.success(`Forked “${template.name}” into My Collections`);
  return copy.id;
}
