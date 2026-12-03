import { kv } from "./factories";
import type { KeyValue } from "./types";

/** Split a raw URL into the part before `?`, the query string, and the hash. Tolerates {{vars}}. */
export function splitUrl(raw: string): { base: string; query: string; hash: string } {
  let rest = raw;
  let hash = "";
  const hashIdx = rest.indexOf("#");
  if (hashIdx >= 0) {
    hash = rest.slice(hashIdx);
    rest = rest.slice(0, hashIdx);
  }
  const qIdx = rest.indexOf("?");
  if (qIdx < 0) return { base: rest, query: "", hash };
  return { base: rest.slice(0, qIdx), query: rest.slice(qIdx + 1), hash };
}

export function parseQuery(query: string): { key: string; value: string }[] {
  if (!query) return [];
  return query
    .split("&")
    .filter((part) => part.length > 0)
    .map((part) => {
      const eq = part.indexOf("=");
      return eq < 0 ? { key: part, value: "" } : { key: part.slice(0, eq), value: part.slice(eq + 1) };
    });
}

/** Characters that would break the query string apart are escaped; everything else (incl. {{vars}}) stays readable. */
function escapeQueryPart(s: string, isKey: boolean): string {
  const out = s.replace(/&/g, "%26").replace(/#/g, "%23");
  return isKey ? out.replace(/=/g, "%3D") : out;
}

export function stringifyQuery(params: KeyValue[]): string {
  return params
    .filter((p) => p.enabled && p.key)
    .map((p) => (p.value === "" ? escapeQueryPart(p.key, true) : `${escapeQueryPart(p.key, true)}=${escapeQueryPart(p.value, false)}`))
    .join("&");
}

/** URL changed by the user → derive the params table, keeping disabled rows and descriptions. */
export function paramsFromUrl(url: string, previous: KeyValue[]): KeyValue[] {
  const parsed = parseQuery(splitUrl(url).query);
  const enabledPrev = previous.filter((p) => p.enabled);
  const result: KeyValue[] = parsed.map((p, i) => {
    const prev = enabledPrev[i];
    if (prev && prev.key === p.key) return { ...prev, value: p.value };
    const sameKey = enabledPrev.find((x) => x.key === p.key);
    return sameKey ? { ...sameKey, value: p.value } : kv(p.key, p.value);
  });
  // keep disabled params at their relative position (appended)
  for (const p of previous) if (!p.enabled) result.push(p);
  return result;
}

/** Params table changed → rebuild the URL's query string. */
export function urlWithParams(url: string, params: KeyValue[]): string {
  const { base, hash } = splitUrl(url);
  const q = stringifyQuery(params);
  return `${base}${q ? `?${q}` : ""}${hash}`;
}

/** Path variables: `:name` segments in the path portion of the URL. */
export function extractPathVariableNames(url: string): string[] {
  const { base } = splitUrl(url);
  // drop scheme + host so ports (":8080") are not mistaken for variables
  const withoutHost = base.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]*/i, "").replace(/^\{\{[^}]+\}\}/, "");
  const names: string[] = [];
  for (const m of withoutHost.matchAll(/(?:^|\/):([A-Za-z_][A-Za-z0-9_-]*)/g)) {
    if (!names.includes(m[1])) names.push(m[1]);
  }
  return names;
}

export function syncPathVariables(url: string, previous: KeyValue[]): KeyValue[] {
  const names = extractPathVariableNames(url);
  return names.map((name) => previous.find((p) => p.key === name) ?? kv(name, ""));
}

export function applyPathVariables(url: string, pathVars: KeyValue[], resolve: (s: string) => string): string {
  const { base, query, hash } = splitUrl(url);
  const m = base.match(/^([a-z][a-z0-9+.-]*:\/\/[^/]*)?(.*)$/i);
  const origin = m?.[1] ?? "";
  let path = m?.[2] ?? base;
  for (const pv of pathVars) {
    if (!pv.key) continue;
    const escaped = pv.key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    path = path.replace(new RegExp(`(^|/):${escaped}(?![A-Za-z0-9_-])`, "g"), (_m, slash: string) => `${slash}${encodePathSegment(resolve(pv.value))}`);
  }
  return `${origin}${path}${query ? `?${query}` : ""}${hash}`;
}

const UNRESERVED_QUERY = /[A-Za-z0-9\-._~!$'()*,;:@/?]/;

function encodeKeepingEscapes(input: string, allowed: RegExp): string {
  let out = "";
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === "%" && /^[0-9A-Fa-f]{2}$/.test(input.slice(i + 1, i + 3))) {
      out += ch;
      continue;
    }
    if (allowed.test(ch)) out += ch;
    else out += encodeURIComponent(ch);
  }
  return out;
}

/** Encode a query key/value, leaving existing %XX escapes intact. */
export function encodeQueryComponent(input: string): string {
  return encodeKeepingEscapes(input, UNRESERVED_QUERY);
}

export function encodePathSegment(input: string): string {
  return encodeKeepingEscapes(input, /[A-Za-z0-9\-._~!$&'()*+,;=:@]/);
}

/** Final URL: resolved base + properly encoded query. Adds http:// when no scheme is present. */
export function finalizeUrl(resolvedUrl: string): string {
  const { base, query, hash } = splitUrl(resolvedUrl.trim());
  let b = base;
  if (b && !/^[a-z][a-z0-9+.-]*:\/\//i.test(b)) b = `https://${b}`;
  b = b.replace(/ /g, "%20");
  const q = parseQuery(query)
    .map(({ key, value }) =>
      value === "" && !query.includes(`${key}=`) ? encodeQueryComponent(key) : `${encodeQueryComponent(key)}=${encodeQueryComponent(value)}`,
    )
    .join("&");
  return `${b}${q ? `?${q}` : ""}${hash}`;
}
