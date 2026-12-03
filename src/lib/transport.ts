"use client";

import type { PreparedRequest, WireBody } from "./prepare";
import { describeBody } from "./prepare";
import type { ProxyResponse } from "./proxy-protocol";
import { base64ToBytes, bytesToBase64 } from "./response";
import type { ExecResult, HeaderList, Settings } from "./types";

export class TransportError extends Error {
  constructor(
    public title: string,
    message: string,
  ) {
    super(message);
  }
}

function headerValue(headers: HeaderList, name: string): string {
  return headers.find(([k]) => k.toLowerCase() === name.toLowerCase())?.[1] ?? "";
}

function toFetchBody(body: WireBody | null): BodyInit | undefined {
  if (!body) return undefined;
  if (body.type === "text") return body.text;
  if (body.type === "base64") return new Blob([base64ToBytes(body.data) as BlobPart]);
  const fd = new FormData();
  for (const p of body.parts) {
    if ("value" in p) fd.append(p.name, p.value);
    else fd.append(p.name, new Blob([base64ToBytes(p.data) as BlobPart], { type: p.contentType }), p.fileName);
  }
  return fd;
}

async function viaProxy(req: PreparedRequest, settings: Settings, signal: AbortSignal): Promise<ExecResult> {
  let res: Response;
  try {
    res = await fetch("/api/proxy", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        method: req.method,
        url: req.url,
        headers: req.headers,
        body: req.body,
        timeoutMs: settings.timeoutMs,
        followRedirects: settings.followRedirects,
      }),
      signal,
    });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw new TransportError("Request cancelled", "The request was cancelled.");
    throw new TransportError("Could not reach the Ferry proxy", "Check your network connection and that the app server is running.");
  }

  if (res.status === 401) throw new TransportError("Session expired", "Your Ferry session has expired. Reload the page and sign in again.");
  if (res.status === 413) throw new TransportError("Request too large", "The request body exceeds the proxy limit (about 4 MB on Vercel).");
  let data: ProxyResponse;
  try {
    data = (await res.json()) as ProxyResponse;
  } catch {
    throw new TransportError("Proxy error", `The proxy returned an unexpected response (HTTP ${res.status}).`);
  }
  if (!data.ok) throw new TransportError(PROXY_ERROR_TITLES[data.error.code] ?? "Request failed", data.error.message);

  return {
    status: data.status,
    statusText: data.statusText,
    timeMs: data.timeMs,
    size: data.size,
    headers: data.headers,
    body: data.body,
    truncated: data.truncated,
    contentType: headerValue(data.headers, "content-type"),
    sent: { method: req.method, url: req.url, headers: data.sentHeaders, bodyPreview: describeBody(req.body) },
    via: "proxy",
    redirects: data.redirects,
    finalUrl: data.finalUrl,
    at: Date.now(),
  };
}

const PROXY_ERROR_TITLES: Record<string, string> = {
  TIMEOUT: "Request timed out",
  BLOCKED_HOST: "Destination blocked",
  DNS: "Could not resolve host",
  CONNECTION: "Connection failed",
  RATE_LIMITED: "Too many requests",
  INVALID_REQUEST: "Invalid request",
  TOO_MANY_REDIRECTS: "Too many redirects",
};

async function direct(req: PreparedRequest, settings: Settings, signal: AbortSignal): Promise<ExecResult> {
  const timeout = AbortSignal.timeout(settings.timeoutMs);
  const combined = AbortSignal.any([signal, timeout]);
  const headers = new Headers();
  for (const [k, v] of req.headers) {
    try {
      headers.append(k, v);
    } catch {
      throw new TransportError("Invalid header", `The header “${k}” has an invalid name or value.`);
    }
  }
  const started = performance.now();
  let res: Response;
  try {
    res = await fetch(req.url, {
      method: req.method,
      headers,
      body: toFetchBody(req.body),
      redirect: settings.followRedirects ? "follow" : "manual",
      signal: combined,
      credentials: "omit",
    });
  } catch (e) {
    const err = e as Error;
    if (timeout.aborted) throw new TransportError("Request timed out", `No response within ${settings.timeoutMs / 1000}s.`);
    if (err.name === "AbortError") throw new TransportError("Request cancelled", "The request was cancelled.");
    throw new TransportError(
      "Network or CORS error",
      "The browser blocked this request or could not connect. Most APIs (including AEP) do not allow direct browser calls (CORS). Switch “Send via” to Ferry proxy in Settings.",
    );
  }
  const buf = new Uint8Array(await res.arrayBuffer());
  const timeMs = performance.now() - started;
  const resHeaders: HeaderList = [];
  res.headers.forEach((v, k) => resHeaders.push([k, v]));
  return {
    status: res.status,
    statusText: res.statusText,
    timeMs,
    size: buf.byteLength,
    headers: resHeaders,
    body: bytesToBase64(buf),
    contentType: res.headers.get("content-type") ?? "",
    sent: { method: req.method, url: req.url, headers: req.headers, bodyPreview: describeBody(req.body) },
    via: "direct",
    finalUrl: res.url,
    at: Date.now(),
  };
}

export function send(req: PreparedRequest, settings: Settings, signal: AbortSignal): Promise<ExecResult> {
  return settings.sendMode === "direct" ? direct(req, settings, signal) : viaProxy(req, settings, signal);
}
