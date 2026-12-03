"use client";

import { useWorkspace } from "@/store/workspace";
import { aepAuth, aepCollectionHeaders, aepEnvironmentVariables, AEP_ENVIRONMENT_NAME } from "./aep";
import { executeRequest } from "./execute";
import { emptyBody, kv, newRequest } from "./factories";
import { newId } from "./id";
import { decodeBody } from "./response";
import { TransportError } from "./transport";
import type { Collection, Environment, HttpMethod } from "./types";

/** Context used for AEP helper calls: Adobe IMS auth + the standard AEP headers. */
export const AEP_HELPER_COLLECTION: Collection = {
  id: "aep-helpers",
  name: "AEP helpers",
  auth: aepAuth(),
  headers: aepCollectionHeaders((k) => `h-${k}`, { sandbox: true }),
  variables: [],
  items: [],
  readOnly: true,
  createdAt: 0,
  updatedAt: 0,
};

export function isAepEnvironment(env: Environment | undefined): boolean {
  if (!env) return false;
  const keys = new Set(env.variables.map((v) => v.key));
  return keys.has("CLIENT_ID") && keys.has("IMS_ORG");
}

export function envValue(env: Environment | undefined, key: string): string {
  return env?.variables.find((v) => v.key === key && v.enabled)?.value ?? "";
}

export class AepError extends Error {
  constructor(
    message: string,
    public status?: number,
  ) {
    super(message);
  }
}

/** Pull a readable message out of Adobe's various error formats. */
function adobeErrorMessage(data: unknown, fallback: string): string {
  if (!data || typeof data !== "object") return fallback;
  const d = data as Record<string, unknown>;
  const pick = (v: unknown) => (typeof v === "string" && v.trim() ? v : undefined);
  const nested = Array.isArray(d.errors) ? (d.errors[0] as Record<string, unknown> | undefined) : undefined;
  return (
    pick(d.detail) ??
    pick(d.message) ??
    pick(d.title) ??
    pick(d.error_description) ??
    pick(d.error) ??
    pick(nested?.message) ??
    pick(nested?.detail) ??
    pick(nested?.title) ??
    fallback
  );
}

export interface AepCallOptions {
  body?: unknown;
  headers?: [string, string][];
  /** Gateway variable for the base URL (default PLATFORM_GATEWAY). */
  gateway?: "PLATFORM_GATEWAY" | "REACTOR_GATEWAY" | "EXPERIENCE_GATEWAY";
  signal?: AbortSignal;
  environmentId?: string | null;
}

/** Call an AEP API with the active environment's credentials (token fetched / refreshed automatically). */
export async function aepCall<T = unknown>(method: HttpMethod, path: string, opts: AepCallOptions = {}): Promise<{ status: number; data: T }> {
  const draft = newRequest({
    method,
    url: `{{${opts.gateway ?? "PLATFORM_GATEWAY"}}}${path}`,
    headers: (opts.headers ?? []).map(([k, v]) => kv(k, v)),
    body: opts.body === undefined ? emptyBody() : { ...emptyBody(), mode: "raw", rawLanguage: "json", raw: JSON.stringify(opts.body) },
  });
  try {
    const { result } = await executeRequest({
      draft,
      collection: AEP_HELPER_COLLECTION,
      environmentId: opts.environmentId,
      signal: opts.signal ?? new AbortController().signal,
      record: false,
    });
    const text = decodeBody(result.body);
    let data: unknown = text;
    try {
      data = text ? JSON.parse(text) : undefined;
    } catch {
      /* not JSON */
    }
    if (result.status >= 400) throw new AepError(`${result.status} ${result.statusText}: ${adobeErrorMessage(data, text.slice(0, 300))}`, result.status);
    return { status: result.status, data: data as T };
  } catch (e) {
    if (e instanceof AepError) throw e;
    if (e instanceof TransportError) throw new AepError(`${e.title}: ${e.message}`);
    throw new AepError((e as Error).message);
  }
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

/* ---------------- typed helpers ---------------- */

export interface Sandbox {
  name: string;
  title?: string;
  type?: string;
  state?: string;
  region?: string;
  isDefault?: boolean;
}

export async function listSandboxes(signal?: AbortSignal): Promise<Sandbox[]> {
  try {
    const { data } = await aepCall<{ sandboxes?: Sandbox[] }>("GET", "/data/foundation/sandbox-management/?limit=100", { signal });
    return (data?.sandboxes ?? []).filter((s) => !s.state || s.state === "active");
  } catch (e) {
    // fall back to the admin listing
    if (e instanceof AepError && (e.status === 403 || e.status === 404)) {
      const { data } = await aepCall<{ sandboxes?: Sandbox[] }>("GET", "/data/foundation/sandbox-management/sandboxes?limit=100", { signal });
      return data?.sandboxes ?? [];
    }
    throw e;
  }
}
