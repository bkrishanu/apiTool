"use client";

import { toast } from "sonner";
import { useRuntime } from "@/store/runtime";
import { useWorkspace } from "@/store/workspace";
import { newId } from "./id";
import { prepareRequest, resolveEffectiveAuth, type PreparedRequest } from "./prepare";
import { decodeBody, getByPath } from "./response";
import { send, TransportError } from "./transport";
import { findAncestors, findItem } from "./tree";
import { expiresInToMs, tokenFromResponse } from "./tokens";
import type { AuthConfig, Collection, ExecResult, FolderItem, RequestItem, TokenTimer } from "./types";
import { buildVarMap, interpolate, unresolvedVariables, type VarMap } from "./variables";

export type Origin = { collectionId: string; requestId: string };

export function findCollection(id: string | undefined): Collection | undefined {
  if (!id) return undefined;
  return useWorkspace.getState().collections.find((c) => c.id === id) ?? useRuntime.getState().aepCollections[id];
}

export async function loadCollection(id: string | undefined): Promise<Collection | undefined> {
  if (!id) return undefined;
  return findCollection(id) ?? (await useRuntime.getState().loadAepCollection(id));
}

export interface VarContext {
  /** Environment to read from; `undefined` = the active environment, `null` = none. */
  environmentId?: string | null;
  /** Highest-precedence values (collection runner data rows). */
  dataVars?: Record<string, string>;
}

function resolveEnvironmentId(environmentId: string | null | undefined): string | null {
  return environmentId === undefined ? useWorkspace.getState().activeEnvironmentId : environmentId;
}

export function buildVars(collection?: Collection, ctx: VarContext = {}): VarMap {
  const s = useWorkspace.getState();
  const envId = resolveEnvironmentId(ctx.environmentId);
  const env = s.environments.find((e) => e.id === envId);
  return buildVarMap([
    { scope: "Global", variables: s.globals },
    { scope: "Collection", variables: collection?.variables },
    { scope: env ? `Environment “${env.name}”` : "Environment", variables: env?.variables },
    { scope: "Data", variables: ctx.dataVars ? Object.entries(ctx.dataVars).map(([key, value]) => ({ id: key, key, value, enabled: true })) : undefined },
  ]);
}

export interface RequestContext {
  collection?: Collection;
  ancestors: FolderItem[];
}

export function requestContext(origin?: Origin): RequestContext {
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
  /** The auth it came from (to renew it from the top bar) and a label for the token timer. */
  auth: AuthConfig;
  label: string;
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
        auth,
        label: "Adobe IMS",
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
        auth,
        label: "OAuth 2.0",
      },
    };
  }
  return {};
}

export class TokenError extends Error {}

interface TokenTarget {
  collectionId?: string;
  /** Environment that receives the token (bound when the request started). */
  environmentId: string | null;
}

/** Save a token into the target environment's variable (or collection / globals when there is no environment). */
function storeTokenVariable(tr: TokenRequest, token: string, target: TokenTarget, expiresAt: number) {
  const ws = useWorkspace.getState();
  const env = ws.environments.find((e) => e.id === target.environmentId);
  if (!env?.variables.some((v) => v.key === tr.tokenVariable && v.value === token)) {
    ws.setVariableValue("environment", tr.tokenVariable, token, { collectionId: target.collectionId, environmentId: target.environmentId, secret: true });
  }
  recordTimer({
    environmentId: target.environmentId,
    variable: tr.tokenVariable,
    tail: token.slice(-8),
    expiresAt,
    label: tr.label,
    renew: { kind: "auth", auth: tr.auth, collectionId: target.collectionId },
  });
}

function recordTimer(t: Omit<TokenTimer, "obtainedAt">) {
  const ws = useWorkspace.getState();
  const key = `${t.environmentId ?? "none"}|${t.variable ?? t.label}`;
  const existing = ws.tokenTimers[key];
  if (existing && existing.tail === t.tail && existing.expiresAt === t.expiresAt) return;
  ws.recordTokenTimer({ ...t, obtainedAt: Date.now() });
}

async function requestToken(tr: TokenRequest, signal: AbortSignal, target: TokenTarget): Promise<string> {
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
  const ms = expiresInToMs(json.expires_in ?? 3600) ?? 3_600_000;
  const expiresAt = Date.now() + ms;
  useWorkspace.getState().setToken(tr.cacheKey, { accessToken: json.access_token, expiresAt });
  storeTokenVariable(tr, json.access_token, target, expiresAt);
  return json.access_token;
}

/** Returns a token to use, or undefined to fall back to {{tokenVariable}}. */
async function ensureToken(
  auth: AuthConfig,
  vars: VarMap,
  signal: AbortSignal,
  target: TokenTarget,
  notes: string[],
): Promise<{ token?: string; cacheKey?: string }> {
  const { request, reason } = tokenRequestFor(auth, vars);
  if (!request) {
    if (reason && reason !== "manual") notes.push(reason);
    return {};
  }
  const cached = useWorkspace.getState().tokens[request.cacheKey];
  if (cached && cached.expiresAt - 60_000 > Date.now()) {
    // the same project may be used by several environments: keep this environment's variable in sync
    storeTokenVariable(request, cached.accessToken, target, cached.expiresAt);
    return { token: cached.accessToken, cacheKey: request.cacheKey };
  }
  notes.push("Fetched a new access token.");
  return { token: await requestToken(request, signal, target), cacheKey: request.cacheKey };
}

/** "Get new token" buttons (auth editor, top bar). Stores the token in the given (default: active) environment. */
export async function fetchTokenNow(
  auth: AuthConfig,
  collection?: Collection,
  environmentId?: string | null,
): Promise<{ expiresAt: number; variable: string }> {
  const envId = resolveEnvironmentId(environmentId);
  const vars = buildVars(collection, { environmentId: envId });
  const { request, reason } = tokenRequestFor(auth, vars);
  if (!request) throw new TokenError(reason === "manual" ? "Automatic token fetch is turned off." : (reason ?? "This auth type does not use tokens."));
  await requestToken(request, new AbortController().signal, { collectionId: collection?.id, environmentId: envId });
  return { expiresAt: useWorkspace.getState().tokens[request.cacheKey]?.expiresAt ?? 0, variable: request.tokenVariable };
}

/** "Get new token" in the top bar: re-run whatever produced the token, into the same environment. */
export async function renewTokenTimer(timer: TokenTimer): Promise<void> {
  if (!timer.renew) throw new TokenError("Send the request that returned this token again to renew it.");
  if (timer.renew.kind === "auth") {
    const collection = await loadCollection(timer.renew.collectionId);
    await fetchTokenNow(timer.renew.auth, collection, timer.environmentId);
    return;
  }
  const { collectionId, requestId } = timer.renew;
  const collection = await loadCollection(collectionId);
  const item = collection ? findItem(collection.items, requestId) : undefined;
  if (item?.kind !== "request") throw new TokenError("The request that returned this token no longer exists.");
  const { result } = await executeRequest({
    draft: structuredClone(item),
    origin: { collectionId, requestId },
    environmentId: timer.environmentId,
    signal: new AbortController().signal,
  });
  if (result.status >= 400) throw new TokenError(`The token request returned HTTP ${result.status}.`);
}

/** False when the token variable has since been changed by hand (the timer no longer describes it). */
export function tokenTimerIsCurrent(timer: TokenTimer): boolean {
  if (!timer.variable || !timer.environmentId) return true;
  const env = useWorkspace.getState().environments.find((e) => e.id === timer.environmentId);
  const v = env?.variables.find((x) => x.key === timer.variable && x.enabled);
  return !v || v.value.endsWith(timer.tail);
}

export function tokenStatus(
  auth: AuthConfig,
  collection?: Collection,
  environmentId?: string | null,
): { expiresAt?: number; cacheKey?: string; reason?: string } {
  const { request, reason } = tokenRequestFor(auth, buildVars(collection, { environmentId }));
  if (!request) return { reason };
  return { cacheKey: request.cacheKey, expiresAt: useWorkspace.getState().tokens[request.cacheKey]?.expiresAt };
}

/* ------------------------------------------------------------------ */
/* Execute                                                              */
/* ------------------------------------------------------------------ */

export function prepareForDisplay(draft: RequestItem, origin: Origin | undefined, mode: "resolved" | "placeholders" | "masked"): PreparedRequest {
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

function applyCaptures(draft: RequestItem, result: ExecResult, target: TokenTarget): string[] {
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
    const secret = /token|secret|password/i.test(c.variable) || undefined;
    const scope = ws.setVariableValue(c.scope, c.variable, str, { collectionId: target.collectionId, environmentId: target.environmentId, secret });
    notes.push(`Set ${scope} variable “${c.variable}”.`);
  }
  return notes;
}

/** A response that hands out a token (e.g. "Get access token" with a capture) starts the top-bar timer right away. */
function recordResponseToken(draft: RequestItem, result: ExecResult, origin: Origin | undefined, target: TokenTarget) {
  if (result.status >= 400) return;
  const found = tokenFromResponse(decodeBody(result.body));
  if (!found) return;
  const capture = draft.captures.find(
    (c) => c.enabled && c.variable && c.source === "body" && /^(access_?token|accessToken)$/i.test(c.path.trim().replace(/^\$\.?/, "")),
  );
  recordTimer({
    environmentId: target.environmentId,
    variable: capture?.variable,
    tail: found.token.slice(-8),
    expiresAt: Date.now() + found.expiresInMs,
    label: draft.name || "Token request",
    renew: origin ? { kind: "request", collectionId: origin.collectionId, requestId: origin.requestId } : undefined,
  });
}

export interface ExecuteOptions {
  draft: RequestItem;
  origin?: Origin;
  /** Use this collection as the context instead of looking up `origin` (AEP helpers). */
  collection?: Collection;
  /** Environment to use and to write tokens / captures into. Default: the environment active when the call starts. */
  environmentId?: string | null;
  dataVars?: Record<string, string>;
  signal: AbortSignal;
  onPhase?: (phase: string) => void;
  /** Add an entry to history (default true). */
  record?: boolean;
}

export interface ExecuteOutcome {
  result: ExecResult;
  prepared: PreparedRequest;
  notes: string[];
}

/** Resolve, authenticate, send and post-process one request. Throws TransportError on failure. */
export async function executeRequest(opts: ExecuteOptions): Promise<ExecuteOutcome> {
  const { draft, origin, signal } = opts;
  const environmentId = resolveEnvironmentId(opts.environmentId);
  const notes: string[] = [];
  const started = Date.now();
  const record = opts.record ?? true;
  let collection: Collection | undefined = opts.collection;

  try {
    if (!draft.url.trim()) throw new TransportError("Enter a URL", "Type a request URL before sending.");
    collection ??= await loadCollection(origin?.collectionId);
    const ancestors = collection && origin ? (findAncestors(collection.items, origin.requestId) ?? []) : [];
    const { auth } = resolveEffectiveAuth(draft, ancestors, collection);
    const varCtx: VarContext = { environmentId, dataVars: opts.dataVars };
    const target: TokenTarget = { collectionId: collection?.id, environmentId };

    let vars = buildVars(collection, varCtx);
    let tokenInfo: { token?: string; cacheKey?: string } = {};
    if (auth.type === "adobe-ims" || auth.type === "oauth2") {
      opts.onPhase?.("Getting access token…");
      try {
        tokenInfo = await ensureToken(auth, vars, signal, target, notes);
      } catch (e) {
        throw new TransportError("Could not get an access token", (e as Error).message);
      }
      vars = buildVars(collection, varCtx);
    }

    const prepared = prepareRequest(draft, { vars, effectiveAuth: auth, collectionHeaders: collection?.headers, accessToken: tokenInfo.token });

    const unresolved = new Set<string>();
    for (const s of [prepared.url, ...prepared.headers.map(([k, v]) => `${k}${v}`)]) unresolvedVariables(s, vars).forEach((n) => unresolved.add(n));
    if (unresolvedVariables(prepared.url, vars).length) {
      throw new TransportError(
        "Unresolved variables in the URL",
        `Set ${[...unresolved].map((n) => `{{${n}}}`).join(", ")} in the active environment, collection or globals. ${environmentId ? "" : "No environment is selected."}`,
      );
    }
    if (unresolved.size) notes.push(`Unresolved: ${[...unresolved].map((n) => `{{${n}}}`).join(", ")}`);
    try {
      new URL(prepared.url);
    } catch {
      throw new TransportError("Invalid URL", `“${prepared.url}” is not a valid URL.`);
    }

    opts.onPhase?.("Sending…");
    const result = await send(prepared, useWorkspace.getState().settings, signal);

    if (result.status === 401 && tokenInfo.cacheKey) {
      useWorkspace.getState().setToken(tokenInfo.cacheKey, null);
      notes.push("Got 401 — the cached token was discarded; the next send fetches a new one.");
    }
    notes.push(...applyCaptures(draft, result, target));
    recordResponseToken(draft, result, origin, target);
    if (result.truncated) notes.push("The response body was larger than the proxy limit and was truncated.");

    if (record) {
      useWorkspace.getState().addHistory({
        id: newId("his"),
        at: started,
        method: draft.method,
        url: prepared.url,
        status: result.status,
        timeMs: result.timeMs,
        request: structuredClone(draft),
        origin,
      });
    }
    return { result, prepared, notes };
  } catch (e) {
    const err = e instanceof TransportError ? e : new TransportError("Unexpected error", (e as Error).message);
    if (record && err.title !== "Request cancelled") {
      useWorkspace.getState().addHistory({
        id: newId("his"),
        at: started,
        method: draft.method,
        url: interpolate(draft.url, buildVars(collection, { environmentId, dataVars: opts.dataVars })),
        error: err.title,
        request: structuredClone(draft),
        origin,
      });
    }
    (err as TransportError & { notes?: string[] }).notes = notes;
    throw err;
  }
}

/** Send the request in a tab and show the outcome in its response panel. */
export async function sendTab(tabId: string): Promise<void> {
  const rt = useRuntime.getState();
  const tab = useWorkspace.getState().tabs.find((t) => t.id === tabId);
  if (!tab) return;
  const existing = rt.responses[tabId];
  existing?.abort?.abort();

  const abort = new AbortController();
  const setPhase = (phase: string) => useRuntime.getState().setResponse(tabId, { loading: true, phase, abort, result: existing?.result });
  setPhase("Preparing…");

  try {
    const { result, notes } = await executeRequest({ draft: tab.draft, origin: tab.origin, signal: abort.signal, onPhase: setPhase });
    useRuntime.getState().setResponse(tabId, { loading: false, result, notes });
    const captured = notes.filter((n) => n.startsWith("Set "));
    if (captured.length) toast.success(captured.join(" "));
  } catch (e) {
    const err = e as TransportError & { notes?: string[] };
    if (err.title === "Request cancelled") {
      useRuntime.getState().setResponse(tabId, { loading: false, result: existing?.result, notes: ["Request cancelled."] });
      return;
    }
    useRuntime.getState().setResponse(tabId, { loading: false, error: { title: err.title, message: err.message }, notes: err.notes });
  }
}

export function cancelTab(tabId: string) {
  useRuntime.getState().responses[tabId]?.abort?.abort();
}
