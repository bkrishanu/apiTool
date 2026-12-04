"use client";

import { useWorkspace } from "@/store/workspace";
import { aepEnvironmentVariables, AEP_ENVIRONMENT_NAME } from "./aep";
import { newId } from "./id";
import type { Environment } from "./types";

export function isAepEnvironment(env: Environment | undefined): boolean {
  if (!env) return false;
  const keys = new Set(env.variables.map((v) => v.key));
  return keys.has("CLIENT_ID") && keys.has("IMS_ORG");
}

export function envValue(env: Environment | undefined, key: string): string {
  return env?.variables.find((v) => v.key === key && v.enabled)?.value ?? "";
}

/** Create another AEP environment (e.g. for a second Developer Console project) and return its id. */
export function createAepEnvironment(name?: string): string {
  const ws = useWorkspace.getState();
  const taken = new Set(ws.environments.map((e) => e.name));
  let n = name?.trim() || AEP_ENVIRONMENT_NAME;
  for (let i = 2; taken.has(n); i++) n = `${name?.trim() || AEP_ENVIRONMENT_NAME} ${i}`;
  return ws.createEnvironment(
    n,
    aepEnvironmentVariables(() => newId()),
  );
}
