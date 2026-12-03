export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(bin);
}

export function decodeBody(b64: string): string {
  try {
    return new TextDecoder("utf-8", { fatal: false }).decode(base64ToBytes(b64));
  } catch {
    return "";
  }
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 2 : 1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

export function formatMs(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

export type BodyKind = "json" | "xml" | "html" | "text" | "image" | "pdf" | "binary";

export function bodyKind(contentType: string, text?: string): BodyKind {
  const ct = contentType.toLowerCase();
  if (/json/.test(ct)) return "json";
  if (/^image\//.test(ct)) return "image";
  if (/pdf/.test(ct)) return "pdf";
  if (/html/.test(ct)) return "html";
  if (/xml/.test(ct)) return "xml";
  if (/^text\//.test(ct) || /javascript|csv|yaml|x-www-form-urlencoded/.test(ct)) return "text";
  if (text !== undefined) {
    const t = text.trimStart();
    if (t.startsWith("{") || t.startsWith("[")) {
      try {
        JSON.parse(text);
        return "json";
      } catch {
        /* not json */
      }
    }
    if (t.startsWith("<")) return /^<!doctype html|^<html/i.test(t) ? "html" : "xml";
    // printable?
    if (!/[\x00-\x08\x0E-\x1F]/.test(text.slice(0, 2000))) return "text";
  }
  return "binary";
}

export function prettyJson(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

export function statusTone(status: number): "success" | "redirect" | "client" | "server" | "info" {
  if (status >= 500) return "server";
  if (status >= 400) return "client";
  if (status >= 300) return "redirect";
  if (status >= 200) return "success";
  return "info";
}

/** Read a value from parsed JSON with a dot / bracket path: `a.b[0]["c-d"]`, optional leading `$.` */
export function getByPath(data: unknown, path: string): unknown {
  const p = path.trim().replace(/^\$\.?/, "");
  if (!p) return data;
  const tokens: (string | number)[] = [];
  const re = /([^.[\]]+)|\[(\d+)\]|\[["']([^"']+)["']\]/g;
  for (const m of p.matchAll(re)) {
    if (m[1] !== undefined) tokens.push(/^\d+$/.test(m[1]) && Array.isArray(data) ? Number(m[1]) : m[1]);
    else if (m[2] !== undefined) tokens.push(Number(m[2]));
    else if (m[3] !== undefined) tokens.push(m[3]);
  }
  let cur: unknown = data;
  for (const t of tokens) {
    if (cur === null || cur === undefined) return undefined;
    if (typeof t === "number") cur = Array.isArray(cur) ? cur[t] : (cur as Record<string, unknown>)[String(t)];
    else cur = (cur as Record<string, unknown>)[t];
  }
  return cur;
}
