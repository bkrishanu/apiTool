"use client";

import { toast } from "sonner";
import { useRuntime } from "@/store/runtime";
import { useWorkspace } from "@/store/workspace";
import { newId } from "./id";
import { prepareRequest, resolveEffectiveAuth, type PreparedRequest } from "./prepare";
import { decodeBody, getByPath } from "./response";
import { send, TransportError } from "./transport";
import { findAncestors } from "./tree";
import type { AuthConfig, Collection, ExecResult, FolderItem, RequestItem } from "./types";
import { buildVarMap, interpolate, unresolvedVariables, type VarMap } from "./variables";

export function findCollection(id: string | undefined): Collection | undefined {
  if (!id) return undefined;
  return useWorkspace.getState().collections.find((c) => c.id === id) ?? useRuntime.getState().aepCollections[id];
}

export async function loadCollection(id: string | undefined): Promise<Collection | undefined> {
  if (!id) return undefined;
  return findCollection(id) ?? (await useRuntime.getState().loadAepCollection(id));
}

export function buildVars(collection?: Collection): VarMap {
  const s = useWorkspace.getState();
  const env = s.environments.find((e) => e.id === s.activeEnvironmentId);
  return buildVarMap([
    { scope: "Global", variables: s.globals },
    { scope: "Collection", variables: collection?.variables },
    { scope: env ? `Environment “${env.name}”` : "Environment", variables: env?.variables },
  ]);
}

export interface RequestContext {
  collection?: Collection;
  ancestors: FolderItem[];
}

export function requestContext(origin?: { collectionId: string; requestId: string }): RequestContext {
  const collection = findCollection(origin?.collectionId);
  const ancestors = collection && origin ? (findAncestors(collection.items, origin.requestId) ?? []) : [];
  return { collection, ancestors };
}

/* ------------------------------------------------------------------ */
/* Tokens (OAuth 2.0 client credentials / Adobe IMS server-to-server)  */
/* ------------------------------------------------------------------ */

interface TokenRequest {
  cacheKey: string;
  tokenUrl: string;
  body: string;
  headers: [string, string][];
  tokenVariable: string;
}

function isUnresolved(s: string) {
  return !s || /\{\{[^}]+\}\}/.test(s);
}

function tokenRequestFor(auth: AuthConfig, vars: VarMap): { request?: TokenRequest; reason?: string } {
  const r = (s: string) => interpolate(s, vars);
  if (auth.type === "adobe-ims" && auth.adobeIms) {
    const c = auth.adobeIms;
    if (!c.autoFetch) return { reason: "manual" };
    const host = r(c.imsHost).replace(/\/+$/, "") || "https://ims-na1.adobelogin.com";
    const clientId = r(c.clientId);
    const secret = r(c.clientSecret);
    const scopes = r(c.scopes);
    if (isUnresolved(clientId) || isUnresolved(secret)) return { reason: "Client ID / secret are not set, so the token variable is used as-is." };
    const body = new URLSearchParams({ grant_type: "client_credentials", client_id: clientId, client_secret: secret, scope: scopes }).toString();
    return {
      request: {
        cacheKey: `ims|${host}|${clientId}|${scopes}`,
        tokenUrl: `${host}/ims/token/v3`,
        body,
        headers: [["Content-Type", "application/x-www-form-urlencoded"]],
        tokenVariable: c.tokenVariable || "ACCESS_TOKEN",
      },
    };
  }
  if (auth.type === "oauth2" && auth.oauth2) {
    const c = auth.oauth2;
    const tokenUrl = r(c.tokenUrl);
    const clientId = r(c.clientId);
    const secret = r(c.clientSecret);
    const scope = r(c.scope);
    if (isUnresolved(tokenUrl) || isUnresolved(clientId)) return { reason: "Token URL / client ID are not set, so the token variable is used as-is." };
    const params = new URLSearchParams({ grant_type: "client_credentials" });
    if (scope) params.set("scope", scope);
    const headers: [string, string][] = [["Content-Type", "application/x-www-form-urlencoded"]];
    if (c.clientAuthentication === "basic") headers.push(["Authorization", `Basic ${btoa(`${clientId}:${secret}`)}`]);
    else {
      params.set("client_id", clientId);
      params.set("client_secret", secret);
    }
    return {
      request: {
        cacheKey: `oauth2|${tokenUrl}|${clientId}|${scope}`,
        tokenUrl,
        body: params.toString(),
        headers,
        tokenVariable: c.tokenVariable || "ACCESS_TOKEN",
      },
    };
  }
  return {};
}

export class TokenError extends Error {}

async function requestToken(tr: TokenRequest, signal: AbortSignal, collectionId?: string): Promise<string> {
  const settings = useWorkspace.getState().settings;
  const prepared: PreparedRequest = { method: "POST", url: tr.tokenUrl, headers: tr.headers, body: { type: "text", text: tr.body } };
  let res: ExecResult;
  try {
    res = await send(prepared, settings, signal);
  } catch (e) {
    throw new TokenError(e instanceof TransportError ? `${e.title}: ${e.message}` : (e as Error).message);
  }
  const text = decodeBody(res.body);
  let json: { access_token?: string; expires_in?: number | string; error?: string; error_description?: string } = {};
  try {
    json = JSON.parse(text);
  } catch {
    /* handled below */
  }
  if (res.status >= 400 || !json.access_token) {
    const detail = json.error_description || json.error || text.slice(0, 300) || `HTTP ${res.status}`;
    throw new TokenError(`Token request failed (HTTP ${res.status}): ${detail}`);
  }
  const expiresIn = Number(json.expires_in ?? 3600);
  // Adobe IMS returns seconds; some older endpoints returned milliseconds
  const ms = expiresIn > 10_000_000 ? expiresIn : expiresIn * 1000;
  const ws = useWorkspace.getState();
  ws.setToken(tr.cacheKey, { accessToken: json.access_token, expiresAt: Date.now() + ms });
  ws.setVariableValue("environment", tr.tokenVariable, json.access_token, { collectionId, secret: true });
  return json.access_token;
}

/** Returns a token to use, or undefined to fall back to {{tokenVariable}}. */
async function ensureToken(
  auth: AuthConfig,
  vars: VarMap,
  signal: AbortSignal,
  collectionId: string | undefined,
  notes: string[],
  force = false,
): Promise<{ token?: string; cacheKey?: string }> {
  const { request, reason } = tokenRequestFor(auth, vars);
  if (!request) {
    if (reason && reason !== "manual") notes.push(reason);
    return {};
  }
  const cached = useWorkspace.getState().tokens[request.cacheKey];
  if (!force && cached && cached.expiresAt - 60_000 > Date.now()) return { token: cached.accessToken, cacheKey: request.cacheKey };
  notes.push("Fetched a new access token.");
  return { token: await requestToken(request, signal, collectionId), cacheKey: request.cacheKey };
}

/** "Get new token" button in the auth editor. */
export async function fetchTokenNow(auth: AuthConfig, collection?: Collection): Promise<{ expiresAt: number; variable: string }> {
  const vars = buildVars(collection);
  const { request, reason } = tokenRequestFor(auth, vars);
  if (!request) throw new TokenError(reason === "manual" ? "Automatic token fetch is turned off." : (reason ?? "This auth type does not use tokens."));
  await requestToken(request, new AbortController().signal, collection?.id);
  return { expiresAt: useWorkspace.getState().tokens[request.cacheKey]?.expiresAt ?? 0, variable: request.tokenVariable };
}

export function tokenStatus(auth: AuthConfig, collection?: Collection): { expiresAt?: number; cacheKey?: string } {
  const { request } = tokenRequestFor(auth, buildVars(collection));
  if (!request) return {};
  return { cacheKey: request.cacheKey, expiresAt: useWorkspace.getState().tokens[request.cacheKey]?.expiresAt };
}

/* ------------------------------------------------------------------ */
/* Send                                                                 */
/* ------------------------------------------------------------------ */

export function prepareForDisplay(
  draft: RequestItem,
  origin: { collectionId: string; requestId: string } | undefined,
  mode: "resolved" | "placeholders" | "masked",
): PreparedRequest {
  const { collection, ancestors } = requestContext(origin);
  const { auth } = resolveEffectiveAuth(draft, ancestors, collection);
  const vars = mode === "placeholders" ? new Map() : buildVars(collection);
  return prepareRequest(draft, {
    vars,
    effectiveAuth: auth,
    collectionHeaders: collection?.headers,
    interpolateOptions: mode === "masked" ? { secretReplacer: (n) => `{{${n}}}`, keepDynamic: true } : { keepDynamic: true },
  });
}

function applyCaptures(draft: RequestItem, result: ExecResult, collectionId: string | undefined): string[] {
  const active = draft.captures.filter((c) => c.enabled && c.variable);
  if (!active.length) return [];
  const notes: string[] = [];
  let json: unknown;
  let parsed = false;
  const ws = useWorkspace.getState();
  for (const c of active) {
    let value: unknown;
    if (c.source === "status") value = result.status;
    else if (c.source === "header") value = result.headers.find(([k]) => k.toLowerCase() === c.path.trim().toLowerCase())?.[1];
    else {
      if (!parsed) {
        parsed = true;
        try {
          json = JSON.parse(decodeBody(result.body));
        } catch {
          json = undefined;
        }
      }
      value = json === undefined ? undefined : getByPath(json, c.path);
    }
    if (value === undefined) {
      notes.push(`Capture “${c.variable}”: nothing found at “${c.path || c.source}”.`);
      continue;
    }
    const str = typeof value === "string" ? value : JSON.stringify(value);
    const scope = ws.setVariableValue(c.scope, c.variable, str, { collectionId });
    notes.push(`Set ${scope} variable “${c.variable}”.`);
  }
  return notes;
}

export async function sendTab(tabId: string): Promise<void> {
  const ws = useWorkspace.getState();
  const rt = useRuntime.getState();
  const tab = ws.tabs.find((t) => t.id === tabId);
  if (!tab) return;
  const existing = rt.responses[tabId];
  existing?.abort?.abort();

  const abort = new AbortController();
  const notes: string[] = [];
  rt.setResponse(tabId, { loading: true, phase: "Preparing…", abort, result: existing?.result });

  const draft = tab.draft;
  const started = Date.now();
  try {
    if (!draft.url.trim()) throw new TransportError("Enter a URL", "Type a request URL before sending.");
    const collection = await loadCollection(tab.origin?.collectionId);
    const ancestors = collection && tab.origin ? (findAncestors(collection.items, tab.origin.requestId) ?? []) : [];
    const { auth } = resolveEffectiveAuth(draft, ancestors, collection);

    let vars = buildVars(collection);
    let tokenInfo: { token?: string; cacheKey?: string } = {};
    if (auth.type === "adobe-ims" || auth.type === "oauth2") {
      useRuntime.getState().setResponse(tabId, { loading: true, phase: "Getting access token…", abort, result: existing?.result });
      try {
        tokenInfo = await ensureToken(auth, vars, abort.signal, collection?.id, notes);
      } catch (e) {
        throw new TransportError("Could not get an access token", (e as Error).message);
      }
      vars = buildVars(collection);
    }

    const prepared = prepareRequest(draft, { vars, effectiveAuth: auth, collectionHeaders: collection?.headers, accessToken: tokenInfo.token });

    const unresolved = new Set<string>();
    for (const s of [prepared.url, ...prepared.headers.map(([k, v]) => `${k}${v}`)]) unresolvedVariables(s, vars).forEach((n) => unresolved.add(n));
    if (unresolvedVariables(prepared.url, vars).length) {
      throw new TransportError(
        "Unresolved variables in the URL",
        `Set ${[...unresolved].map((n) => `{{${n}}}`).join(", ")} in the active environment, collection or globals. ${useWorkspace.getState().activeEnvironmentId ? "" : "No environment is selected."}`,
      );
    }
    if (unresolved.size) notes.push(`Unresolved: ${[...unresolved].map((n) => `{{${n}}}`).join(", ")}`);
    try {
      new URL(prepared.url);
    } catch {
      throw new TransportError("Invalid URL", `“${prepared.url}” is not a valid URL.`);
    }

    useRuntime.getState().setResponse(tabId, { loading: true, phase: "Sending…", abort, result: existing?.result });
    const result = await send(prepared, useWorkspace.getState().settings, abort.signal);

    if (result.status === 401 && tokenInfo.cacheKey) {
      useWorkspace.getState().setToken(tokenInfo.cacheKey, null);
      notes.push("Got 401 — the cached token was discarded; the next send fetches a new one.");
    }
    notes.push(...applyCaptures(draft, result, collection?.id));
    if (result.truncated) notes.push("The response body was larger than the proxy limit and was truncated.");

    useRuntime.getState().setResponse(tabId, { loading: false, result, notes });
    useWorkspace.getState().addHistory({
      id: newId("his"),
      at: started,
      method: draft.method,
      url: prepared.url,
      status: result.status,
      timeMs: result.timeMs,
      request: structuredClone(draft),
      origin: tab.origin,
    });
    const captured = notes.filter((n) => n.startsWith("Set "));
    if (captured.length) toast.success(captured.join(" "));
  } catch (e) {
    const err = e instanceof TransportError ? { title: e.title, message: e.message } : { title: "Unexpected error", message: (e as Error).message };
    if (err.title === "Request cancelled") {
      useRuntime.getState().setResponse(tabId, { loading: false, result: existing?.result, notes: ["Request cancelled."] });
      return;
    }
    useRuntime.getState().setResponse(tabId, { loading: false, error: err, notes });
    useWorkspace.getState().addHistory({
      id: newId("his"),
      at: started,
      method: draft.method,
      url: interpolate(draft.url, buildVars(findCollection(tab.origin?.collectionId))),
      error: err.title,
      request: structuredClone(draft),
      origin: tab.origin,
    });
  }
}

export function cancelTab(tabId: string) {
  useRuntime.getState().responses[tabId]?.abort?.abort();
}
