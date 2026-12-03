import { STATUS_CODES } from "node:http";
import { randomBytes } from "node:crypto";
import zlib from "node:zlib";
import { promisify } from "node:util";
import { Agent, request as undiciRequest } from "undici";
import { proxyRequestSchema, type ProxyFailure, type ProxyRequest, type ProxySuccess } from "@/lib/proxy-protocol";
import { assertAllowedUrl, BlockedHostError, guardedLookup } from "@/lib/server/network-guard";
import { clientIp, rateLimit } from "@/lib/server/rate-limit";

export const maxDuration = 60;

/** Vercel functions accept ~4.5 MB request bodies and return ~4.5 MB responses (base64 adds ~33%). */
const MAX_REQUEST_BYTES = 4 * 1024 * 1024;
const MAX_RESPONSE_BYTES = Number(process.env.FERRY_MAX_RESPONSE_BYTES ?? 3 * 1024 * 1024);
const MAX_REDIRECTS = 10;
const RATE_LIMIT = Number(process.env.FERRY_RATE_LIMIT_PER_MINUTE ?? 120);
const USER_AGENT = "Ferry/1.0 (+https://github.com/bkrishanu/apiTool)";

const agent = new Agent({
  connect: { lookup: guardedLookup, timeout: 15_000 },
  headersTimeout: 120_000,
  bodyTimeout: 120_000,
});

const gunzip = promisify(zlib.gunzip);
const inflate = promisify(zlib.inflate);
const inflateRaw = promisify(zlib.inflateRaw);
const brotli = promisify(zlib.brotliDecompress);
const zstd = typeof zlib.zstdDecompress === "function" ? promisify(zlib.zstdDecompress) : undefined;

// hop-by-hop / transport headers the proxy controls itself
const STRIPPED_REQUEST_HEADERS = new Set([
  "host",
  "content-length",
  "connection",
  "transfer-encoding",
  "keep-alive",
  "upgrade",
  "proxy-connection",
  "te",
  "trailer",
]);

function fail(status: number, code: string, message: string, extraHeaders: Record<string, string> = {}) {
  const body: ProxyFailure = { ok: false, error: { code, message } };
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", ...extraHeaders } });
}

function buildMultipart(parts: Extract<NonNullable<ProxyRequest["body"]>, { type: "multipart" }>["parts"]): { body: Buffer; contentType: string } {
  const boundary = `----FerryFormBoundary${randomBytes(12).toString("hex")}`;
  const chunks: Buffer[] = [];
  const esc = (s: string) => s.replace(/"/g, "%22").replace(/\r?\n/g, " ");
  for (const p of parts) {
    if ("value" in p) {
      chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${esc(p.name)}"\r\n\r\n${p.value}\r\n`));
    } else {
      chunks.push(
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="${esc(p.name)}"; filename="${esc(p.fileName)}"\r\nContent-Type: ${p.contentType}\r\n\r\n`,
        ),
      );
      chunks.push(Buffer.from(p.data, "base64"));
      chunks.push(Buffer.from("\r\n"));
    }
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  return { body: Buffer.concat(chunks), contentType: `multipart/form-data; boundary=${boundary}` };
}

async function decompress(buf: Buffer, encoding: string): Promise<Buffer> {
  const enc = encoding.toLowerCase().trim();
  try {
    if (enc === "gzip" || enc === "x-gzip") return await gunzip(buf);
    if (enc === "br") return await brotli(buf);
    if (enc === "deflate") {
      try {
        return await inflate(buf);
      } catch {
        return await inflateRaw(buf);
      }
    }
    if (enc === "zstd" && zstd) return await zstd(buf);
  } catch {
    /* fall through and return the raw bytes */
  }
  return buf;
}

function flattenHeaders(h: Record<string, string | string[] | undefined>): [string, string][] {
  const out: [string, string][] = [];
  for (const [k, v] of Object.entries(h)) {
    if (v === undefined) continue;
    if (Array.isArray(v)) for (const x of v) out.push([k, x]);
    else out.push([k, v]);
  }
  return out;
}

export async function POST(req: Request) {
  const ip = clientIp(req.headers);
  const rl = rateLimit(`proxy:${ip}`, RATE_LIMIT);
  if (!rl.ok) return fail(429, "RATE_LIMITED", `Too many requests. Try again in ${rl.retryAfterSec}s.`, { "Retry-After": String(rl.retryAfterSec) });

  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > MAX_REQUEST_BYTES * 1.4) return fail(413, "INVALID_REQUEST", "The request body is too large for the proxy.");

  let parsed: ProxyRequest;
  try {
    const json = await req.json();
    const result = proxyRequestSchema.safeParse(json);
    if (!result.success) return fail(400, "INVALID_REQUEST", result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
    parsed = result.data;
  } catch {
    return fail(400, "INVALID_REQUEST", "The proxy expects a JSON body.");
  }

  // Build the outbound body
  let body: Buffer | undefined;
  let multipartType: string | undefined;
  if (parsed.body) {
    if (parsed.body.type === "text") body = Buffer.from(parsed.body.text, "utf8");
    else if (parsed.body.type === "base64") body = Buffer.from(parsed.body.data, "base64");
    else {
      const mp = buildMultipart(parsed.body.parts);
      body = mp.body;
      multipartType = mp.contentType;
    }
    if (body.length > MAX_REQUEST_BYTES) return fail(413, "INVALID_REQUEST", "The request body exceeds 4 MB.");
  }

  // Outbound headers — exactly what the user specified, plus a few defaults we report back
  const headers: [string, string][] = [];
  for (const [k, v] of parsed.headers) {
    const name = k.trim();
    if (!name || STRIPPED_REQUEST_HEADERS.has(name.toLowerCase())) continue;
    if (!/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(name)) return fail(400, "INVALID_REQUEST", `Invalid header name “${name}”.`);
    if (/[\r\n\0]/.test(v)) return fail(400, "INVALID_REQUEST", `Header “${name}” contains invalid characters.`);
    headers.push([name, v]);
  }
  const has = (n: string) => headers.some(([k]) => k.toLowerCase() === n);
  if (multipartType) {
    const idx = headers.findIndex(([k]) => k.toLowerCase() === "content-type");
    if (idx >= 0) headers.splice(idx, 1);
    headers.push(["Content-Type", multipartType]);
  }
  if (!has("user-agent")) headers.push(["User-Agent", USER_AGENT]);
  if (!has("accept")) headers.push(["Accept", "*/*"]);
  if (!has("accept-encoding")) headers.push(["Accept-Encoding", zstd ? "gzip, deflate, br, zstd" : "gzip, deflate, br"]);

  const timeout = AbortSignal.timeout(parsed.timeoutMs);
  const signal = AbortSignal.any([timeout, req.signal]);
  let method = parsed.method.toUpperCase();
  let currentUrl = parsed.url;
  let currentBody = body;
  const redirects: string[] = [];
  const started = performance.now();

  try {
    for (;;) {
      const url = new URL(currentUrl);
      assertAllowedUrl(url);
      const res = await undiciRequest(url, {
        method: method as "GET",
        headers: Object.fromEntries(groupHeaders(headers)),
        body: currentBody,
        dispatcher: agent,
        signal,
      });

      const location = res.headers.location;
      if (parsed.followRedirects && [301, 302, 303, 307, 308].includes(res.statusCode) && location) {
        await res.body.dump();
        if (redirects.length >= MAX_REDIRECTS) return fail(502, "TOO_MANY_REDIRECTS", `Stopped after ${MAX_REDIRECTS} redirects.`);
        const next = new URL(Array.isArray(location) ? location[0] : location, url).toString();
        redirects.push(next);
        if (res.statusCode === 303 || ((res.statusCode === 301 || res.statusCode === 302) && method === "POST")) {
          method = "GET";
          currentBody = undefined;
          for (let i = headers.length - 1; i >= 0; i--) if (["content-type"].includes(headers[i][0].toLowerCase())) headers.splice(i, 1);
        }
        // never forward credentials to a different origin
        if (new URL(next).origin !== url.origin) {
          for (let i = headers.length - 1; i >= 0; i--)
            if (["authorization", "cookie", "x-api-key"].includes(headers[i][0].toLowerCase())) headers.splice(i, 1);
        }
        currentUrl = next;
        continue;
      }

      // Read the body with a hard cap
      const chunks: Buffer[] = [];
      let received = 0;
      let truncated = false;
      const rawCap = MAX_RESPONSE_BYTES * 4;
      for await (const chunk of res.body) {
        const buf = chunk as Buffer;
        received += buf.length;
        if (received > rawCap) {
          truncated = true;
          chunks.push(buf.subarray(0, buf.length - (received - rawCap)));
          res.body.destroy();
          break;
        }
        chunks.push(buf);
      }
      const timeMs = performance.now() - started;
      let data: Buffer = Buffer.concat(chunks);
      const encoding = res.headers["content-encoding"];
      if (encoding && !truncated) data = await decompress(data, Array.isArray(encoding) ? encoding[0] : encoding);
      const size = data.length;
      if (data.length > MAX_RESPONSE_BYTES) {
        data = data.subarray(0, MAX_RESPONSE_BYTES);
        truncated = true;
      }

      const sentHeaders: [string, string][] = [["Host", url.host], ...headers];
      if (currentBody) sentHeaders.push(["Content-Length", String(currentBody.length)]);

      const out: ProxySuccess = {
        ok: true,
        status: res.statusCode,
        statusText: STATUS_CODES[res.statusCode] ?? "",
        headers: flattenHeaders(res.headers),
        sentHeaders,
        body: data.toString("base64"),
        size,
        truncated,
        timeMs,
        finalUrl: currentUrl,
        redirects,
      };
      return Response.json(out, { headers: { "Cache-Control": "no-store" } });
    }
  } catch (e) {
    const err = e as NodeJS.ErrnoException & { cause?: NodeJS.ErrnoException };
    const cause = err.cause ?? err;
    if (err instanceof BlockedHostError || cause instanceof BlockedHostError) return fail(403, "BLOCKED_HOST", (cause as Error).message);
    if (timeout.aborted) return fail(504, "TIMEOUT", `No response within ${parsed.timeoutMs / 1000}s.`);
    if (req.signal.aborted) return fail(499, "CANCELLED", "The request was cancelled.");
    if (cause.code === "ENOTFOUND" || cause.code === "EAI_AGAIN") return fail(502, "DNS", `Could not resolve “${new URL(currentUrl).hostname}”.`);
    if (cause.code === "ECONNREFUSED") return fail(502, "CONNECTION", "The server refused the connection.");
    if (cause.code === "ECONNRESET") return fail(502, "CONNECTION", "The connection was reset by the server.");
    if (cause.code?.startsWith("ERR_TLS") || cause.code?.includes("CERT")) return fail(502, "CONNECTION", `TLS error: ${cause.message}`);
    if (cause.code === "UND_ERR_CONNECT_TIMEOUT") return fail(504, "TIMEOUT", "Timed out while connecting to the server.");
    // never echo request details (headers / bodies may contain secrets)
    return fail(502, "CONNECTION", cause.message || "The request failed.");
  }
}

/** undici accepts an object of headers; repeated names are joined (except where arrays are valid). */
function groupHeaders(list: [string, string][]): [string, string | string[]][] {
  const map = new Map<string, { name: string; values: string[] }>();
  for (const [k, v] of list) {
    const key = k.toLowerCase();
    const entry = map.get(key);
    if (entry) entry.values.push(v);
    else map.set(key, { name: k, values: [v] });
  }
  return [...map.values()].map(({ name, values }) => [name, values.length === 1 ? values[0] : values]);
}
