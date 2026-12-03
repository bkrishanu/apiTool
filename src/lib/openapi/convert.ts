/**
 * Convert an OpenAPI 3.x or Swagger 2.0 document into a Ferry collection.
 * Used by scripts/import-aep-specs.ts (and unit tests). No network or file-system access here.
 */
import type { AuthConfig, Collection, FolderItem, FormField, HttpMethod, KeyValue, RequestItem, TreeItem } from "../types";

type Json = Record<string, unknown>;
const METHODS = ["get", "post", "put", "patch", "delete", "head", "options"] as const;

export interface ConvertOptions {
  /** Stable prefix for ids, e.g. "aep-catalog". */
  idPrefix: string;
  name?: string;
  /** Map a server origin (e.g. https://platform.adobe.io) to a variable expression. */
  mapOrigin?: (origin: string) => string;
  /** Header parameters handled at collection level (lower-case). */
  collectionHeaderNames?: string[];
  collectionHeaders?: KeyValue[];
  auth?: AuthConfig;
  docsUrl?: (operationId: string | undefined) => string | undefined;
  source?: Collection["source"];
  /** Optional cap on description length (characters). */
  maxDescription?: number;
}

/** FNV-1a → base36; deterministic ids keep regenerated collections stable (open tabs keep working). */
export function stableId(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
    h2 = Math.imul(h2 ^ c, 2246822519) >>> 0;
  }
  return (h1.toString(36) + h2.toString(36)).slice(0, 12);
}

class Resolver {
  constructor(private doc: Json) {}

  get(ref: string): unknown {
    if (!ref.startsWith("#/")) return undefined;
    let cur: unknown = this.doc;
    for (const raw of ref.slice(2).split("/")) {
      const key = raw.replace(/~1/g, "/").replace(/~0/g, "~");
      cur = cur && typeof cur === "object" ? (cur as Json)[decodeURIComponent(key)] : undefined;
    }
    return cur;
  }

  /** Shallow deref (follows $ref chains). */
  deref<T = Json>(node: unknown, seen = new Set<string>()): T | undefined {
    let cur = node;
    while (cur && typeof cur === "object" && typeof (cur as Json).$ref === "string") {
      const ref = (cur as Json).$ref as string;
      if (seen.has(ref)) return undefined;
      seen.add(ref);
      cur = this.get(ref);
    }
    return cur as T | undefined;
  }
}

function str(v: unknown): string {
  if (v === undefined || v === null) return "";
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return JSON.stringify(v);
}

function cleanText(s: string | undefined): string | undefined {
  if (!s) return undefined;
  return s
    .replace(/<\/?span>/g, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<code>([\s\S]*?)<\/code>/gi, "`$1`")
    .replace(/<\/t[hd]>\s*<t[hd]>/gi, " | ")
    .replace(/<\/tr>/gi, "\n")
    .replace(/<\/?(table|thead|tbody|tr|th|td|p|div|ul|ol)[^>]*>/gi, "")
    .replace(/<li>/gi, "- ")
    .replace(/<\/li>/gi, "\n")
    .replace(/<\/?(strong|b)>/gi, "**")
    .replace(/<\/?(em|i)>/gi, "_")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Pull the first media type mentioned in a header description, e.g. `application/vnd.adobe.xed-id+json`. */
export function mediaTypeHint(description: string | undefined): string | undefined {
  if (!description) return undefined;
  const m = description.match(/(?:<code>|`)\s*([a-z]+\/[A-Za-z0-9.+-]+(?:\s*;\s*[A-Za-z0-9.+-]+=[A-Za-z0-9.#-]+)*)/);
  return m?.[1].replace(/revision=#/, "revision=1");
}

function truncate(s: string | undefined, max: number): string | undefined {
  if (!s) return s;
  return s.length > max ? `${s.slice(0, max).trimEnd()}…` : s;
}

/* ---------------- sample generation from schema ---------------- */

function sampleFromSchema(schemaIn: unknown, r: Resolver, depth = 0, seen = new Set<string>()): unknown {
  if (!schemaIn || typeof schemaIn !== "object") return undefined;
  const schema = schemaIn as Json;
  if (typeof schema.$ref === "string") {
    const ref = schema.$ref;
    if (seen.has(ref) || depth > 6) return undefined;
    const next = new Set(seen);
    next.add(ref);
    return sampleFromSchema(r.get(ref), r, depth, next);
  }
  if (schema.example !== undefined) return schema.example;
  if (schema["x-example"] !== undefined) return schema["x-example"];
  if (schema.default !== undefined) return schema.default;
  if (Array.isArray(schema.enum) && schema.enum.length) return schema.enum[0];

  if (Array.isArray(schema.allOf)) {
    const merged: Json = {};
    let any = false;
    for (const part of schema.allOf) {
      const v = sampleFromSchema(part, r, depth + 1, seen);
      if (v && typeof v === "object" && !Array.isArray(v)) {
        Object.assign(merged, v);
        any = true;
      }
    }
    if (any) return merged;
  }
  for (const key of ["oneOf", "anyOf"] as const) {
    if (Array.isArray(schema[key]) && (schema[key] as unknown[]).length) return sampleFromSchema((schema[key] as unknown[])[0], r, depth + 1, seen);
  }

  const type = schema.type ?? (schema.properties ? "object" : schema.items ? "array" : undefined);
  if (depth > 5) return type === "array" ? [] : type === "object" ? {} : undefined;
  switch (type) {
    case "object": {
      const out: Json = {};
      const props = (schema.properties ?? {}) as Json;
      const required = new Set((schema.required as string[] | undefined) ?? []);
      const keys = Object.keys(props)
        .sort((a, b) => Number(required.has(b)) - Number(required.has(a)))
        .slice(0, 25);
      for (const k of keys) {
        const p = r.deref<Json>(props[k]);
        if (p?.readOnly) continue;
        const v = sampleFromSchema(props[k], r, depth + 1, seen);
        if (v !== undefined) out[k] = v;
      }
      if (!keys.length && schema.additionalProperties && typeof schema.additionalProperties === "object") {
        const v = sampleFromSchema(schema.additionalProperties, r, depth + 1, seen);
        if (v !== undefined) out.key = v;
      }
      return out;
    }
    case "array": {
      const v = sampleFromSchema(schema.items, r, depth + 1, seen);
      return v === undefined ? [] : [v];
    }
    case "integer":
    case "number":
      return typeof schema.minimum === "number" ? schema.minimum : 0;
    case "boolean":
      return true;
    case "string": {
      const fmt = schema.format as string | undefined;
      if (fmt === "date-time") return "2024-01-01T00:00:00Z";
      if (fmt === "date") return "2024-01-01";
      if (fmt === "uuid") return "00000000-0000-0000-0000-000000000000";
      if (fmt === "uri" || fmt === "url") return "https://example.com";
      if (fmt === "email") return "user@example.com";
      return "string";
    }
    default:
      return undefined;
  }
}

/* ---------------- parameters ---------------- */

interface Param {
  name: string;
  in: string;
  required?: boolean;
  description?: string;
  example?: unknown;
  "x-example"?: unknown;
  default?: unknown;
  enum?: unknown[];
  schema?: Json;
  examples?: Json;
  type?: string;
}

function paramExample(p: Param, r: Resolver): string {
  const schema = r.deref<Json>(p.schema);
  const examplesFirst = p.examples ? r.deref<Json>(Object.values(p.examples)[0])?.value : undefined;
  const candidates = [
    p.example,
    p["x-example"],
    examplesFirst,
    p.default,
    p.enum?.[0],
    schema?.example,
    schema?.default,
    (schema?.enum as unknown[] | undefined)?.[0],
  ];
  for (const c of candidates) if (c !== undefined && c !== null) return str(c);
  return "";
}

function mergeParams(pathLevel: unknown[] | undefined, opLevel: unknown[] | undefined, r: Resolver): Param[] {
  const map = new Map<string, Param>();
  for (const raw of [...(pathLevel ?? []), ...(opLevel ?? [])]) {
    const p = r.deref<Param>(raw);
    if (!p?.name || !p.in) continue;
    map.set(`${p.in}:${p.name.toLowerCase()}`, p);
  }
  return [...map.values()];
}

/* ---------------- base URL ---------------- */

export function baseUrlOf(doc: Json, mapOrigin: (origin: string) => string = (o) => o): string {
  let raw = "";
  if (Array.isArray(doc.servers) && doc.servers.length) {
    const server = doc.servers[0] as { url: string; variables?: Record<string, { default?: string }> };
    raw = server.url.replace(/\{([^}]+)\}/g, (_m, name: string) => server.variables?.[name]?.default ?? name);
  } else if (doc.host) {
    raw = `https://${doc.host}${(doc.basePath as string | undefined) ?? ""}`;
  }
  if (raw.startsWith("//")) raw = `https:${raw}`;
  const m = raw.match(/^(https?:\/\/[^/]+)(.*)$/i);
  if (!m) return raw.replace(/\/+$/, "");
  return `${mapOrigin(m[1])}${m[2].replace(/\/+$/, "")}`;
}

/* ---------------- main ---------------- */

const STANDARD_SKIP = new Set(["authorization", "content-length", "host"]);

export function convertOpenApi(doc: Json, opts: ConvertOptions): Collection {
  const r = new Resolver(doc);
  const isSwagger2 = typeof doc.swagger === "string";
  const base = baseUrlOf(doc, opts.mapOrigin);
  const maxDesc = opts.maxDescription ?? 3000;
  const skipHeaders = new Set([...(opts.collectionHeaderNames ?? []).map((h) => h.toLowerCase()), ...STANDARD_SKIP]);
  const info = (doc.info ?? {}) as Json;

  const tagOrder = ((doc.tags as { name: string; description?: string }[] | undefined) ?? []).map((t) => t.name);
  const tagDescriptions = new Map(((doc.tags as { name: string; description?: string }[] | undefined) ?? []).map((t) => [t.name, t.description]));
  const folders = new Map<string, FolderItem>();
  const rootRequests: RequestItem[] = [];

  const folderFor = (tag: string): FolderItem => {
    let f = folders.get(tag);
    if (!f) {
      f = {
        kind: "folder",
        id: `fld_${stableId(`${opts.idPrefix}|tag|${tag}`)}`,
        name: tag,
        auth: { type: "inherit" },
        items: [],
        description: truncate(cleanText(tagDescriptions.get(tag)), 1500),
      };
      folders.set(tag, f);
    }
    return f;
  };

  const paths = (doc.paths ?? {}) as Record<string, Json>;
  for (const [path, pathItemRaw] of Object.entries(paths)) {
    const pathItem = r.deref<Json>(pathItemRaw) ?? {};
    for (const method of METHODS) {
      const op = pathItem[method] as Json | undefined;
      if (!op) continue;
      const params = mergeParams(pathItem.parameters as unknown[], op.parameters as unknown[], r);

      const urlPath = path.replace(/\{([^}]+)\}/g, (_m, name: string) => `:${name.replace(/[^A-Za-z0-9_-]/g, "_")}`);
      const query = params.filter((p) => p.in === "query");
      const headerParams = params.filter((p) => p.in === "header" && !skipHeaders.has(p.name.toLowerCase()));
      const pathParams = params.filter((p) => p.in === "path");

      const kvs = (list: Param[], enabledIf: (p: Param) => boolean): KeyValue[] =>
        list.map((p) => ({
          id: stableId(`${opts.idPrefix}|${method}|${path}|${p.in}|${p.name}`),
          key: p.name,
          value: paramExample(p, r),
          enabled: enabledIf(p),
          ...(p.description ? { description: truncate(cleanText(p.description), 300) } : {}),
        }));

      // some specs put a fixed query string in the path itself (e.g. "/batches/{id}?action=COMPLETE")
      const [pathOnly, fixedQuery = ""] = urlPath.split("?");
      const fixedParams: KeyValue[] = fixedQuery
        .split("&")
        .filter(Boolean)
        .map((pair) => {
          const [key, value = ""] = pair.split("=");
          return { id: stableId(`${opts.idPrefix}|${method}|${path}|fixed|${key}`), key, value, enabled: true };
        });
      const paramsKv = [...fixedParams, ...kvs(query, (p) => !!p.required).filter((p) => !fixedParams.some((f) => f.key === p.key))];
      const enabledQuery = paramsKv.filter((p) => p.enabled && p.key).map((p) => (p.value === "" ? p.key : `${p.key}=${p.value}`));
      const url = `${base}${pathOnly}${enabledQuery.length ? `?${enabledQuery.join("&")}` : ""}`;

      const headers = kvs(headerParams, (p) => !!p.required)
        .map((h, i) => {
          if (h.value !== "") return h;
          const hint = mediaTypeHint(headerParams[i].description);
          return hint ? { ...h, value: hint } : { ...h, enabled: false };
        })
        .filter((h) => !(h.value === "" && /^(content-type|accept-encoding)$/i.test(h.key)))
        .filter((h) => !/^\{?ACCESS_TOKEN\}?$|^Bearer /i.test(h.value));
      const pathVariables: KeyValue[] = pathParams.map((p) => ({
        id: stableId(`${opts.idPrefix}|${method}|${path}|path|${p.name}`),
        key: p.name.replace(/[^A-Za-z0-9_-]/g, "_"),
        value: paramExample(p, r),
        enabled: true,
        ...(p.description ? { description: truncate(cleanText(p.description), 300) } : {}),
      }));

      // ---- body ----
      const body: RequestItem["body"] = { mode: "none", raw: "", rawLanguage: "json", formData: [], urlencoded: [] };
      let bodyNote: string | undefined;
      let contentType: string | undefined;
      if (!isSwagger2 && op.requestBody) {
        const rb = r.deref<Json>(op.requestBody);
        const content = (rb?.content ?? {}) as Record<string, Json>;
        const types = Object.keys(content);
        const chosen = types.find((t) => /json/i.test(t)) ?? types[0];
        if (chosen) {
          const media = content[chosen];
          contentType = chosen === "*/*" ? undefined : chosen;
          if (/multipart\/form-data|x-www-form-urlencoded/i.test(chosen)) {
            const schema = r.deref<Json>(media.schema);
            const props = (schema?.properties ?? {}) as Json;
            const fields: FormField[] = Object.entries(props).map(([k, v]) => {
              const s = r.deref<Json>(v) ?? {};
              const isFile = s.format === "binary" || s.type === "file";
              return {
                id: stableId(`${opts.idPrefix}|${method}|${path}|form|${k}`),
                key: k,
                value: isFile ? "" : str(sampleFromSchema(v, r) ?? ""),
                enabled: true,
                kind: isFile ? "file" : "text",
              };
            });
            if (/multipart/i.test(chosen)) {
              body.mode = "form-data";
              body.formData = fields;
            } else {
              body.mode = "urlencoded";
              body.urlencoded = fields.map(({ id, key, value, enabled }) => ({ id, key, value, enabled }));
            }
            contentType = undefined;
          } else {
            let example: unknown = media.example;
            if (example === undefined && media.examples && typeof media.examples === "object") {
              const first = Object.values(media.examples as Json)[0];
              example = r.deref<Json>(first)?.value;
            }
            if (example === undefined) {
              example = sampleFromSchema(media.schema, r);
              if (example !== undefined) bodyNote = "The example body was generated from the API schema — adjust the values before sending.";
            }
            body.mode = "raw";
            body.rawLanguage = /xml/i.test(chosen) ? "xml" : /json/i.test(chosen) || chosen === "*/*" ? "json" : "text";
            body.raw = example === undefined ? "" : typeof example === "string" ? example : JSON.stringify(example, null, 2);
          }
        }
      } else if (isSwagger2) {
        const bodyParam = params.find((p) => p.in === "body");
        const formParams = params.filter((p) => p.in === "formData");
        const consumes = ((op.consumes ?? doc.consumes) as string[] | undefined) ?? [];
        if (bodyParam) {
          const schema = bodyParam.schema;
          const xExamples = (bodyParam as unknown as Json)["x-examples"] as Json | undefined;
          let example: unknown = xExamples ? Object.values(xExamples)[0] : undefined;
          if (example === undefined) {
            example = sampleFromSchema(schema, r);
            if (example !== undefined) bodyNote = "The example body was generated from the API schema — adjust the values before sending.";
          }
          body.mode = "raw";
          body.rawLanguage = "json";
          body.raw = example === undefined ? "" : typeof example === "string" ? example : JSON.stringify(example, null, 2);
          contentType = consumes.find((c) => /json/i.test(c)) ?? consumes[0];
        } else if (formParams.length) {
          const fields: FormField[] = formParams.map((p) => ({
            id: stableId(`${opts.idPrefix}|${method}|${path}|form|${p.name}`),
            key: p.name,
            value: p.type === "file" ? "" : paramExample(p, r),
            enabled: !!p.required,
            kind: p.type === "file" ? "file" : "text",
          }));
          if (consumes.some((c) => /multipart/i.test(c)) || fields.some((f) => f.kind === "file")) {
            body.mode = "form-data";
            body.formData = fields;
          } else {
            body.mode = "urlencoded";
            body.urlencoded = fields.map(({ id, key, value, enabled }) => ({ id, key, value, enabled }));
          }
        }
      }

      // An explicit, non-default content type (e.g. application/vnd.api+json) must be sent as-is
      if (
        contentType &&
        body.mode === "raw" &&
        contentType.toLowerCase() !== "application/json" &&
        !headers.some((h) => h.key.toLowerCase() === "content-type")
      ) {
        headers.push({ id: stableId(`${opts.idPrefix}|${method}|${path}|ct`), key: "Content-Type", value: contentType, enabled: true });
      }

      const operationId = op.operationId as string | undefined;
      const summary = cleanText(op.summary as string | undefined);
      const description = [cleanText(op.description as string | undefined), bodyNote].filter(Boolean).join("\n\n");
      const req: RequestItem = {
        kind: "request",
        id: `req_${stableId(`${opts.idPrefix}|${method}|${path}`)}`,
        name: summary || operationId || `${method.toUpperCase()} ${path}`,
        method: method.toUpperCase() as HttpMethod,
        url,
        params: paramsKv,
        pathVariables,
        headers,
        auth: { type: "inherit" },
        body,
        captures: [],
        ...(description ? { description: truncate(description, maxDesc) } : {}),
        ...(opts.docsUrl?.(operationId) ? { docsUrl: opts.docsUrl(operationId) } : {}),
      };

      const tags = op.tags as string[] | undefined;
      if (tags?.length) folderFor(tags[0]).items.push(req);
      else rootRequests.push(req);
    }
  }

  const orderedFolders = [...folders.values()].sort((a, b) => {
    const ia = tagOrder.indexOf(a.name);
    const ib = tagOrder.indexOf(b.name);
    return (ia < 0 ? 1e9 : ia) - (ib < 0 ? 1e9 : ib);
  });
  const items: TreeItem[] = [...orderedFolders, ...rootRequests];

  const firstParagraph = cleanText(info.description as string | undefined)?.split(/\n\s*\n/)[0];
  return {
    id: opts.idPrefix,
    name: opts.name ?? (info.title as string) ?? opts.idPrefix,
    description: truncate(firstParagraph, 1200),
    auth: opts.auth ?? { type: "none" },
    headers: opts.collectionHeaders ?? [],
    variables: [],
    items,
    readOnly: true,
    source: opts.source,
    createdAt: 0,
    updatedAt: 0,
  };
}

/** Which of the given (lower-case) header names are declared by at least one operation. */
export function declaredHeaders(doc: Json, names: string[]): Set<string> {
  const r = new Resolver(doc);
  const found = new Set<string>();
  for (const pathItemRaw of Object.values((doc.paths ?? {}) as Record<string, Json>)) {
    const pathItem = r.deref<Json>(pathItemRaw) ?? {};
    for (const m of METHODS) {
      const op = pathItem[m] as Json | undefined;
      if (!op) continue;
      for (const p of mergeParams(pathItem.parameters as unknown[], op.parameters as unknown[], r)) {
        if (p.in === "header" && names.includes(p.name.toLowerCase())) found.add(p.name.toLowerCase());
      }
    }
  }
  return found;
}
