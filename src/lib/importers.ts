import { z } from "zod";
import { emptyBody, kv, newCollection, newEnvironment, newFolder, newRequest, variable } from "./factories";
import { newId } from "./id";
import { cloneTree } from "./tree";
import {
  HTTP_METHODS,
  RAW_LANGUAGES,
  type AuthConfig,
  type Collection,
  type Environment,
  type FormField,
  type HttpMethod,
  type RawLanguage,
  type RequestItem,
  type TreeItem,
  type Variable,
} from "./types";
import { paramsFromUrl, syncPathVariables, urlWithParams } from "./url";
import { parseOpenApiText } from "./openapi/import";
import { AEP_ENV_TEMPLATE } from "./aep";

export class ImportError extends Error {}

export const FERRY_FORMAT_VERSION = 1;

/* ------------------------------------------------------------------ */
/* Environments                                                        */
/* ------------------------------------------------------------------ */

const scalar = z.union([z.string(), z.number(), z.boolean(), z.null()]);

const ferryEnvSchema = z.object({
  ferry: z.literal("environment"),
  environment: z.object({
    name: z.string(),
    color: z.string().optional(),
    variables: z.array(z.object({ key: z.string(), value: scalar, enabled: z.boolean().optional(), secret: z.boolean().optional() }).passthrough()),
  }),
});

const postmanEnvSchema = z
  .object({
    name: z.string().optional(),
    // Postman stores text, but some exports (e.g. Adobe Developer Console) put arrays in `value`
    values: z.array(z.object({ key: z.string(), value: z.unknown().optional(), enabled: z.boolean().optional(), type: z.string().optional() }).passthrough()),
  })
  .passthrough();

const kvArraySchema = z.array(
  z
    .object({
      key: z.string(),
      value: z.union([scalar, z.record(z.string(), z.unknown()), z.array(z.unknown())]).optional(),
      enabled: z.boolean().optional(),
      secret: z.boolean().optional(),
    })
    .passthrough(),
);

const flatObjectSchema = z.record(z.string(), z.unknown());

const SECRET_HINT = /(secret|password|token|private|api[_-]?key|client_secret)/i;

function toStr(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  // a list of plain values (e.g. OAuth scopes) becomes "a,b,c"
  if (Array.isArray(v) && v.every((x) => ["string", "number", "boolean"].includes(typeof x))) return v.join(",");
  return JSON.stringify(v);
}

export interface ParsedEnvironment {
  name?: string;
  color?: string;
  variables: Variable[];
  format: "ferry" | "postman" | "array" | "object";
  /** Recognised as Adobe Developer Console credentials and mapped to Ferry's AEP variable names. */
  adobe?: { mapped: string[]; added: string[] };
}

/**
 * Adobe Developer Console's Postman downloads use API_KEY (= client id) and IMS (host without scheme).
 * Map them to the names Ferry's AEP collections use and fill in missing AEP template variables.
 */
export function normalizeAdobeVariables(vars: Variable[]): { variables: Variable[]; adobe?: { mapped: string[]; added: string[] } } {
  const has = (k: string) => vars.some((v) => v.key === k);
  const get = (k: string) => vars.find((v) => v.key === k)?.value ?? "";
  const looksAdobe = has("IMS_ORG") && (has("CLIENT_ID") || has("API_KEY")) && (has("CLIENT_SECRET") || has("ACCESS_TOKEN"));
  if (!looksAdobe) return { variables: vars };

  const mapped: string[] = [];
  const out = vars.map((v) => (v.key === "API_KEY" ? { ...v, secret: false } : v));
  if (!has("CLIENT_ID") && has("API_KEY")) {
    out.push(variable("CLIENT_ID", get("API_KEY")));
    mapped.push("API_KEY → CLIENT_ID");
  }
  if (!has("IMS_HOST") && has("IMS") && get("IMS")) {
    const host = get("IMS").trim();
    out.push(variable("IMS_HOST", /^https?:\/\//i.test(host) ? host : `https://${host}`));
    mapped.push("IMS → IMS_HOST");
  }
  const added: string[] = [];
  for (const [key, value, secret, description] of AEP_ENV_TEMPLATE) {
    if (out.some((v) => v.key === key)) continue;
    out.push({ ...variable(key, value, secret), description });
    added.push(key);
  }
  for (const v of out) if (/^(CLIENT_SECRET|ACCESS_TOKEN)$/.test(v.key)) v.secret = true;
  return { variables: out, adobe: { mapped, added } };
}

/**
 * Accepts:
 *  - Ferry environment export   { ferry: "environment", environment: { name, variables } }
 *  - Postman environment export { name, values: [{ key, value, enabled, type }] }
 *  - Array of pairs             [{ key, value, secret? }]
 *  - Flat object                { "KEY": "value", ... }
 */
export function parseEnvironmentJson(text: string): ParsedEnvironment {
  const parsed = parseEnvironmentFormats(text);
  const { variables, adobe } = normalizeAdobeVariables(parsed.variables);
  return { ...parsed, variables, ...(adobe ? { adobe } : {}) };
}

function parseEnvironmentFormats(text: string): ParsedEnvironment {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (e) {
    throw new ImportError(`Invalid JSON: ${(e as Error).message}`);
  }

  const ferry = ferryEnvSchema.safeParse(data);
  if (ferry.success) {
    return {
      name: ferry.data.environment.name,
      ...(ferry.data.environment.color ? { color: ferry.data.environment.color } : {}),
      format: "ferry",
      variables: ferry.data.environment.variables.map((v) => variable(v.key, toStr(v.value), !!v.secret, v.enabled ?? true)),
    };
  }

  const postman = postmanEnvSchema.safeParse(data);
  if (postman.success && !Array.isArray(data)) {
    return {
      name: postman.data.name,
      format: "postman",
      variables: postman.data.values.map((v) =>
        variable(v.key, toStr(v.value), v.type === "secret" || /secret|password|token/i.test(v.key), v.enabled ?? true),
      ),
    };
  }

  const arr = kvArraySchema.safeParse(data);
  if (arr.success) {
    return {
      format: "array",
      variables: arr.data.map((v) => variable(v.key, toStr(v.value), v.secret ?? SECRET_HINT.test(v.key), v.enabled ?? true)),
    };
  }

  const obj = flatObjectSchema.safeParse(data);
  if (obj.success && !Array.isArray(data)) {
    const entries = Object.entries(obj.data);
    if (!entries.length) throw new ImportError("The JSON object has no variables.");
    return {
      format: "object",
      variables: entries.map(([k, v]) => variable(k, toStr(v), SECRET_HINT.test(k))),
    };
  }

  throw new ImportError(
    'Unrecognised format. Use a flat object ({"KEY": "value"}), an array of {key, value}, a Postman environment, or a Ferry environment export.',
  );
}

export function exportEnvironment(env: Environment, opts: { stripSecrets: boolean }) {
  return {
    ferry: "environment" as const,
    version: FERRY_FORMAT_VERSION,
    environment: {
      name: env.name,
      ...(env.color ? { color: env.color } : {}),
      variables: env.variables.map((v) => ({
        key: v.key,
        value: v.secret && opts.stripSecrets ? "" : v.value,
        enabled: v.enabled,
        ...(v.secret ? { secret: true } : {}),
      })),
    },
  };
}

/** Merge imported variables into an existing list (same key → value replaced). */
export function mergeVariables(existing: Variable[], incoming: Variable[]): Variable[] {
  const out = [...existing];
  for (const v of incoming) {
    const idx = out.findIndex((x) => x.key === v.key);
    if (idx >= 0) out[idx] = { ...out[idx], value: v.value, secret: v.secret || out[idx].secret };
    else out.push(v);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Collections                                                          */
/* ------------------------------------------------------------------ */

export function exportCollection(col: Collection, opts: { stripSecrets: boolean } = { stripSecrets: false }) {
  const copy: Collection = structuredClone(col);
  delete copy.readOnly;
  if (opts.stripSecrets) copy.variables = copy.variables.map((v) => (v.secret ? { ...v, value: "" } : v));
  return { ferry: "collection" as const, version: FERRY_FORMAT_VERSION, collection: copy };
}

const ferryCollectionSchema = z.object({
  ferry: z.literal("collection"),
  collection: z.object({ name: z.string(), items: z.array(z.unknown()) }).passthrough(),
});

/* --- Postman v2.0 / v2.1 --- */

type PmKV = { key?: string; value?: unknown; disabled?: boolean; description?: unknown; type?: string; src?: unknown };

function pmDescription(d: unknown): string | undefined {
  if (!d) return undefined;
  if (typeof d === "string") return d;
  if (typeof d === "object" && d && "content" in d) return String((d as { content: unknown }).content ?? "");
  return undefined;
}

function pmAuthParams(section: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (Array.isArray(section)) {
    for (const p of section as PmKV[]) if (p.key) out[p.key] = toStr(p.value);
  } else if (section && typeof section === "object") {
    for (const [k, v] of Object.entries(section)) out[k] = toStr(v);
  }
  return out;
}

function pmAuth(auth: unknown, fallback: AuthConfig): AuthConfig {
  if (!auth || typeof auth !== "object") return fallback;
  const a = auth as Record<string, unknown> & { type?: string };
  switch (a.type) {
    case "noauth":
      return { type: "none" };
    case "bearer":
      return { type: "bearer", bearer: { token: pmAuthParams(a.bearer).token ?? "" } };
    case "basic": {
      const p = pmAuthParams(a.basic);
      return { type: "basic", basic: { username: p.username ?? "", password: p.password ?? "" } };
    }
    case "apikey": {
      const p = pmAuthParams(a.apikey);
      return { type: "apikey", apikey: { key: p.key ?? "", value: p.value ?? "", addTo: p.in === "query" ? "query" : "header" } };
    }
    case "oauth2": {
      const p = pmAuthParams(a.oauth2);
      if (p.accessToken && !p.clientSecret) return { type: "bearer", bearer: { token: p.accessToken } };
      return {
        type: "oauth2",
        oauth2: {
          tokenUrl: p.accessTokenUrl ?? "",
          clientId: p.clientId ?? "",
          clientSecret: p.clientSecret ?? "",
          scope: p.scope ?? "",
          clientAuthentication: p.client_authentication === "header" ? "basic" : "body",
          tokenVariable: "ACCESS_TOKEN",
        },
      };
    }
    default:
      return fallback;
  }
}

function pmUrl(url: unknown): { raw: string; pathVars: { key: string; value: string }[] } {
  if (!url) return { raw: "", pathVars: [] };
  if (typeof url === "string") return { raw: url, pathVars: [] };
  const u = url as { raw?: string; protocol?: string; host?: string | string[]; path?: string | string[]; query?: PmKV[]; variable?: PmKV[]; port?: string };
  let raw = u.raw;
  if (!raw) {
    const host = Array.isArray(u.host) ? u.host.join(".") : (u.host ?? "");
    const path = Array.isArray(u.path) ? u.path.join("/") : (u.path ?? "");
    raw = `${u.protocol ? `${u.protocol}://` : ""}${host}${u.port ? `:${u.port}` : ""}${path ? `/${path}` : ""}`;
    const q = (u.query ?? []).filter((x) => !x.disabled && x.key).map((x) => `${x.key}=${toStr(x.value)}`);
    if (q.length) raw += `?${q.join("&")}`;
  }
  return { raw, pathVars: (u.variable ?? []).filter((v) => v.key).map((v) => ({ key: v.key!, value: toStr(v.value) })) };
}

function pmRequest(name: string, req: unknown, description?: string): RequestItem {
  const r = newRequest({ name: name || "Request", description });
  if (typeof req === "string") {
    r.url = req;
    r.params = paramsFromUrl(req, []);
    r.pathVariables = syncPathVariables(req, []);
    return r;
  }
  const q = (req ?? {}) as {
    method?: string;
    header?: PmKV[] | string;
    url?: unknown;
    body?: {
      mode?: string;
      raw?: string;
      options?: { raw?: { language?: string } };
      urlencoded?: PmKV[];
      formdata?: PmKV[];
      graphql?: { query?: string; variables?: string };
    };
    auth?: unknown;
    description?: unknown;
  };
  const method = (q.method ?? "GET").toUpperCase();
  r.method = ((HTTP_METHODS as readonly string[]).includes(method) ? method : "GET") as HttpMethod;
  const { raw, pathVars } = pmUrl(q.url);
  r.url = raw;
  r.params = paramsFromUrl(raw, []);
  // Postman keeps disabled query params only in the structured url
  if (q.url && typeof q.url === "object") {
    const disabled = ((q.url as { query?: PmKV[] }).query ?? []).filter((x) => x.disabled && x.key);
    r.params.push(...disabled.map((x) => kv(x.key!, toStr(x.value), false, pmDescription(x.description))));
  }
  r.pathVariables = syncPathVariables(raw, []).map((pv) => ({ ...pv, value: pathVars.find((x) => x.key === pv.key)?.value ?? "" }));
  if (Array.isArray(q.header)) {
    r.headers = q.header.filter((h) => h.key).map((h) => kv(h.key!, toStr(h.value), !h.disabled, pmDescription(h.description)));
  }
  r.description = r.description ?? pmDescription(q.description);
  r.auth = q.auth ? pmAuth(q.auth, { type: "inherit" }) : { type: "inherit" };

  const b = q.body;
  if (b?.mode === "raw") {
    const lang = (b.options?.raw?.language ?? "text") as string;
    r.body = {
      ...emptyBody(),
      mode: "raw",
      raw: b.raw ?? "",
      rawLanguage: (RAW_LANGUAGES as readonly string[]).includes(lang) ? (lang as RawLanguage) : "text",
    };
    if (lang === "text" && /^\s*[{[]/.test(b.raw ?? "")) r.body.rawLanguage = "json";
  } else if (b?.mode === "urlencoded") {
    r.body = { ...emptyBody(), mode: "urlencoded", urlencoded: (b.urlencoded ?? []).filter((x) => x.key).map((x) => kv(x.key!, toStr(x.value), !x.disabled)) };
  } else if (b?.mode === "formdata") {
    r.body = {
      ...emptyBody(),
      mode: "form-data",
      formData: (b.formdata ?? [])
        .filter((x) => x.key)
        .map((x): FormField => ({
          id: newId(),
          key: x.key!,
          value: x.type === "file" ? "" : toStr(x.value),
          enabled: !x.disabled,
          kind: x.type === "file" ? "file" : "text",
          ...(x.type === "file" ? { fileName: typeof x.src === "string" ? x.src.split(/[\\/]/).pop() : undefined } : {}),
        })),
    };
  } else if (b?.mode === "graphql" && b.graphql) {
    let variables: unknown = {};
    try {
      variables = b.graphql.variables ? JSON.parse(b.graphql.variables) : {};
    } catch {
      variables = {};
    }
    r.body = { ...emptyBody(), mode: "raw", rawLanguage: "json", raw: JSON.stringify({ query: b.graphql.query ?? "", variables }, null, 2) };
  }
  r.url = urlWithParams(r.url, r.params);
  return r;
}

function pmItems(items: unknown[]): TreeItem[] {
  const out: TreeItem[] = [];
  for (const raw of items) {
    const it = raw as { name?: string; item?: unknown[]; request?: unknown; description?: unknown; auth?: unknown };
    if (Array.isArray(it.item)) {
      const f = newFolder(it.name ?? "Folder", pmItems(it.item));
      f.description = pmDescription(it.description);
      if (it.auth) f.auth = pmAuth(it.auth, { type: "inherit" });
      out.push(f);
    } else if (it.request !== undefined) {
      out.push(pmRequest(it.name ?? "Request", it.request, pmDescription(it.description)));
    }
  }
  return out;
}

export function isPostmanCollection(data: unknown): boolean {
  return !!data && typeof data === "object" && "info" in data && "item" in data && Array.isArray((data as { item: unknown }).item);
}

export interface ParsedCollection {
  collection: Collection;
  format: "ferry" | "postman";
}

export function parseCollectionJson(text: string): ParsedCollection {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (e) {
    throw new ImportError(`Invalid JSON: ${(e as Error).message}`);
  }

  const ferry = ferryCollectionSchema.safeParse(data);
  if (ferry.success) {
    const src = ferry.data.collection as unknown as Collection;
    const col = newCollection(src.name, {
      description: src.description,
      auth: src.auth ?? { type: "none" },
      headers: (src.headers ?? []).map((h) => ({ ...h, id: newId() })),
      variables: (src.variables ?? []).map((v) => ({ ...v, id: newId() })),
      items: cloneTree((src.items ?? []) as TreeItem[]),
      source: src.source,
    });
    return { collection: col, format: "ferry" };
  }

  if (isPostmanCollection(data)) {
    const pm = data as { info: { name?: string; description?: unknown }; item: unknown[]; auth?: unknown; variable?: PmKV[] };
    const col = newCollection(pm.info.name ?? "Imported collection", {
      description: pmDescription(pm.info.description),
      auth: pmAuth(pm.auth, { type: "none" }),
      variables: (pm.variable ?? []).filter((v) => v.key).map((v) => variable(v.key!, toStr(v.value), false, !v.disabled)),
      items: pmItems(pm.item),
    });
    return { collection: col, format: "postman" };
  }

  throw new ImportError("Unrecognised collection format. Ferry collection exports and Postman v2.0/v2.1 collections are supported.");
}

/* ------------------------------------------------------------------ */
/* Workspace backup                                                     */
/* ------------------------------------------------------------------ */

export function exportWorkspace(data: { collections: Collection[]; environments: Environment[]; globals: Variable[] }, opts: { stripSecrets: boolean }) {
  const strip = (vars: Variable[]) => (opts.stripSecrets ? vars.map((v) => (v.secret ? { ...v, value: "" } : v)) : vars);
  return {
    ferry: "workspace" as const,
    version: FERRY_FORMAT_VERSION,
    exportedAt: new Date().toISOString(),
    collections: data.collections.filter((c) => !c.readOnly).map((c) => ({ ...c, variables: strip(c.variables) })),
    environments: data.environments.map((e) => ({ ...e, variables: strip(e.variables) })),
    globals: strip(data.globals),
  };
}

/** Detect what kind of document was dropped into the import dialog. */
export function detectImportKind(text: string): "collection" | "environment" | "workspace" | "openapi" | "unknown" {
  if (parseOpenApiText(text)) return "openapi";
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return "unknown";
  }
  if (!data || typeof data !== "object") return "unknown";
  const d = data as Record<string, unknown>;
  if (d.ferry === "workspace") return "workspace";
  if (d.ferry === "collection" || isPostmanCollection(d)) return "collection";
  // everything else is treated as an environment (Ferry/Postman env, array of pairs or a flat object)
  return "environment";
}

export function parseWorkspaceJson(text: string): { collections: Collection[]; environments: Environment[]; globals: Variable[] } {
  const data = JSON.parse(text) as { ferry?: string; collections?: Collection[]; environments?: Environment[]; globals?: Variable[] };
  if (data.ferry !== "workspace") throw new ImportError("Not a Ferry workspace backup.");
  return {
    collections: (data.collections ?? []).map((c) => parseCollectionJson(JSON.stringify({ ferry: "collection", collection: c })).collection),
    environments: (data.environments ?? []).map((e) => ({
      ...newEnvironment(
        e.name,
        e.variables.map((v) => ({ ...v, id: newId() })),
      ),
      ...(e.color ? { color: e.color } : {}),
    })),
    globals: (data.globals ?? []).map((v) => ({ ...v, id: newId() })),
  };
}
