import type { AuthConfig, Collection, FolderItem, HeaderList, KeyValue, RequestItem } from "./types";
import { interpolate, type InterpolateOptions, type VarMap } from "./variables";
import { applyPathVariables, encodeQueryComponent, finalizeUrl, paramsFromUrl, splitUrl } from "./url";

/** Body as it travels to the proxy (or to fetch in direct mode). */
export type WireBody =
  | { type: "text"; text: string }
  | { type: "base64"; data: string }
  | {
      type: "multipart";
      parts: ({ name: string; value: string } | { name: string; fileName: string; contentType: string; data: string })[];
    };

export interface PreparedRequest {
  method: string;
  url: string;
  headers: HeaderList;
  body: WireBody | null;
}

export interface EffectiveAuth {
  auth: AuthConfig;
  /** Where the auth came from, for display ("Collection", folder name, "Request"). */
  source: string;
  level: "request" | "folder" | "collection" | "none";
  folderId?: string;
}

/** Walk request → folders (nearest first) → collection until a non-inherit auth is found. */
export function resolveEffectiveAuth(request: RequestItem, ancestors: FolderItem[], collection?: Pick<Collection, "auth" | "name">): EffectiveAuth {
  if (request.auth.type !== "inherit") return { auth: request.auth, source: "Request", level: "request" };
  for (let i = ancestors.length - 1; i >= 0; i--) {
    const f = ancestors[i];
    if (f.auth.type !== "inherit") return { auth: f.auth, source: `Folder “${f.name}”`, level: "folder", folderId: f.id };
  }
  if (collection && collection.auth.type !== "inherit") return { auth: collection.auth, source: `Collection “${collection.name}”`, level: "collection" };
  return { auth: { type: "none" }, source: "None", level: "none" };
}

export interface PrepareContext {
  vars: VarMap;
  effectiveAuth: AuthConfig;
  collectionHeaders?: KeyValue[];
  /** Access token for oauth2 / adobe-ims auth (already fetched, or a placeholder). */
  accessToken?: string;
  interpolateOptions?: InterpolateOptions;
}

function hasHeader(headers: HeaderList, name: string): boolean {
  const n = name.toLowerCase();
  return headers.some(([k]) => k.toLowerCase() === n);
}

function setHeader(headers: HeaderList, name: string, value: string) {
  const n = name.toLowerCase();
  const idx = headers.findIndex(([k]) => k.toLowerCase() === n);
  if (idx >= 0) headers[idx] = [headers[idx][0], value];
  else headers.push([name, value]);
}

function base64Utf8(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

const CONTENT_TYPES: Record<string, string> = {
  json: "application/json",
  text: "text/plain",
  xml: "application/xml",
  html: "text/html",
  javascript: "application/javascript",
};

export function prepareRequest(request: RequestItem, ctx: PrepareContext): PreparedRequest {
  // one counter value per request: {{$counter}} in the URL and the body is the same number
  const opts: InterpolateOptions = { ...ctx.interpolateOptions, counters: ctx.interpolateOptions?.counters ?? new Map() };
  const r = (s: string) => interpolate(s, ctx.vars, opts);

  // URL: path variables, then query params from the table (source of truth), properly encoded
  const params = paramsFromUrl(request.url, request.params).filter((p) => p.enabled && p.key);
  const { base } = splitUrl(request.url);
  const withPath = applyPathVariables(r(base), request.pathVariables, r);
  const queryParts = params.map((p) => {
    const k = encodeQueryComponent(r(p.key));
    const v = r(p.value);
    return v === "" ? k : `${k}=${encodeQueryComponent(v)}`;
  });

  const headers: HeaderList = [];
  for (const h of ctx.collectionHeaders ?? []) {
    if (!h.enabled || !h.key) continue;
    const override = request.headerOverrides?.[h.key.toLowerCase()];
    if (override?.disabled) continue;
    setHeader(headers, r(h.key), r(override?.value ?? h.value));
  }
  for (const h of request.headers) if (h.enabled && h.key) setHeader(headers, r(h.key), r(h.value));

  // Auth
  const auth = ctx.effectiveAuth;
  switch (auth.type) {
    case "bearer":
      if (auth.bearer?.token) setHeader(headers, "Authorization", `Bearer ${r(auth.bearer.token)}`);
      break;
    case "basic": {
      const u = r(auth.basic?.username ?? "");
      const p = r(auth.basic?.password ?? "");
      setHeader(headers, "Authorization", `Basic ${base64Utf8(`${u}:${p}`)}`);
      break;
    }
    case "apikey": {
      const key = r(auth.apikey?.key ?? "");
      const value = r(auth.apikey?.value ?? "");
      if (key) {
        if (auth.apikey?.addTo === "query") queryParts.push(`${encodeQueryComponent(key)}=${encodeQueryComponent(value)}`);
        else setHeader(headers, key, value);
      }
      break;
    }
    case "oauth2":
    case "adobe-ims": {
      const tokenVar = auth.type === "oauth2" ? auth.oauth2?.tokenVariable : auth.adobeIms?.tokenVariable;
      const token = ctx.accessToken ?? (tokenVar ? r(`{{${tokenVar}}}`) : "");
      if (token) setHeader(headers, "Authorization", `Bearer ${token}`);
      break;
    }
    default:
      break;
  }

  // Body
  let body: WireBody | null = null;
  const method = request.method.toUpperCase();
  const b = request.body;
  if (method !== "GET" && method !== "HEAD") {
    switch (b.mode) {
      case "raw":
        body = { type: "text", text: r(b.raw) };
        if (!hasHeader(headers, "Content-Type")) setHeader(headers, "Content-Type", CONTENT_TYPES[b.rawLanguage] ?? "text/plain");
        break;
      case "urlencoded": {
        const text = b.urlencoded
          .filter((f) => f.enabled && f.key)
          .map((f) => `${encodeURIComponent(r(f.key))}=${encodeURIComponent(r(f.value))}`)
          .join("&");
        body = { type: "text", text };
        if (!hasHeader(headers, "Content-Type")) setHeader(headers, "Content-Type", "application/x-www-form-urlencoded");
        break;
      }
      case "form-data": {
        body = {
          type: "multipart",
          parts: b.formData
            .filter((f) => f.enabled && f.key)
            .map((f) =>
              f.kind === "file"
                ? { name: r(f.key), fileName: f.fileName ?? "file", contentType: f.fileType || "application/octet-stream", data: f.fileData ?? "" }
                : { name: r(f.key), value: r(f.value) },
            ),
        };
        // the boundary is generated when the multipart body is built
        const idx = headers.findIndex(([k]) => k.toLowerCase() === "content-type");
        if (idx >= 0 && !/boundary=/i.test(headers[idx][1])) headers.splice(idx, 1);
        break;
      }
      case "binary":
        if (b.binary) {
          body = { type: "base64", data: b.binary.data };
          if (!hasHeader(headers, "Content-Type")) setHeader(headers, "Content-Type", b.binary.fileType || "application/octet-stream");
        }
        break;
      default:
        break;
    }
  }

  const query = queryParts.join("&");
  const url = finalizeUrl(withPath) + (query ? `?${query}` : "");
  return { method, url, headers, body };
}

/** Human-readable body for the "Request" tab and cURL. */
export function describeBody(body: WireBody | null): string | undefined {
  if (!body) return undefined;
  if (body.type === "text") return body.text;
  if (body.type === "base64") return `<binary ${Math.round((body.data.length * 3) / 4)} bytes>`;
  return body.parts.map((p) => ("value" in p ? `${p.name}=${p.value}` : `${p.name}=@${p.fileName}`)).join("\n");
}
