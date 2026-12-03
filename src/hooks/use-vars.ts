"use client";

import { useMemo } from "react";
import { useRuntime } from "@/store/runtime";
import { useWorkspace } from "@/store/workspace";
import { buildVarMap, type VarMap } from "@/lib/variables";

/** Variable map (globals < collection < active environment) for a collection, reactive to edits. */
export function useVarMap(collectionId?: string): VarMap {
  const globals = useWorkspace((s) => s.globals);
  const env = useWorkspace((s) => s.environments.find((e) => e.id === s.activeEnvironmentId));
  const userCol = useWorkspace((s) => (collectionId ? s.collections.find((c) => c.id === collectionId) : undefined));
  const aepCol = useRuntime((s) => (collectionId ? s.aepCollections[collectionId] : undefined));
  const colVars = (userCol ?? aepCol)?.variables;
  return useMemo(
    () =>
      buildVarMap([
        { scope: "Global", variables: globals },
        { scope: "Collection", variables: colVars },
        { scope: env ? `Environment · ${env.name}` : "Environment", variables: env?.variables },
      ]),
    [globals, colVars, env],
  );
}
