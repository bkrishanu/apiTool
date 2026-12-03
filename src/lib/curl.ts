import { emptyBody, kv, newRequest } from "./factories";
import type { PreparedRequest } from "./prepare";
import { HTTP_METHODS, type FormField, type HttpMethod, type RequestItem } from "./types";
import { newId } from "./id";
import { paramsFromUrl, syncPathVariables } from "./url";

/** POSIX single-quote escaping. */
export function shellQuote(value: string): string {
  if (value === "") return "''";
  if (/^[A-Za-z0-9_\-.,/:=@%+]+$/.test(value)) return value;
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export function toCurl(req: PreparedRequest, opts: { multiline?: boolean } = {}): string {
  const multiline = opts.multiline ?? true;
  const first = ["curl"];
  if (req.method !== "GET" || req.body) first.push(`-X ${req.method}`);
  first.push(shellQuote(req.url));
  const parts: string[] = [first.join(" ")];
  for (const [k, v] of req.headers) parts.push(`-H ${shellQuote(`${k}: ${v}`)}`);
  const body = req.body;
  if (body) {
    if (body.type === "text") {
      if (body.text !== "") parts.push(`--data-raw ${shellQuote(body.text)}`);
    } else if (body.type === "base64") {
      parts.push(`--data-binary @file`);
    } else {
      for (const p of body.parts) {
        if ("value" in p) parts.push(`-F ${shellQuote(`${p.name}=${p.value}`)}`);
        else parts.push(`-F ${shellQuote(`${p.name}=@${p.fileName};type=${p.contentType}`)}`);
      }
    }
  }
  return parts.join(multiline ? " \\\n  " : " ");
}

/** Split a shell command line into arguments (handles quotes, escapes and line continuations). */
export function tokenizeShell(input: string): string[] {
  const src = input.replace(/\\\r?\n/g, " ").replace(/\^\r?\n/g, " "); // bash and cmd.exe continuations
  const tokens: string[] = [];
  let cur = "";
  let inToken = false;
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch === "'") {
      inToken = true;
      const end = src.indexOf("'", i + 1);
      cur += src.slice(i + 1, end < 0 ? src.length : end);
      i = end < 0 ? src.length : end + 1;
    } else if (ch === "$" && src[i + 1] === "'") {
      // ANSI-C quoting $'...'
      inToken = true;
      i += 2;
      while (i < src.length && src[i] !== "'") {
        if (src[i] === "\\" && i + 1 < src.length) {
          const n = src[i + 1];
          cur += n === "n" ? "\n" : n === "t" ? "\t" : n === "r" ? "\r" : n;
          i += 2;
        } else cur += src[i++];
      }
      i++;
    } else if (ch === '"') {
      inToken = true;
      i++;
      while (i < src.length && src[i] !== '"') {
        if (src[i] === "\\" && i + 1 < src.length && '"\\$`'.includes(src[i + 1])) {
          cur += src[i + 1];
          i += 2;
        } else cur += src[i++];
      }
      i++;
    } else if (ch === "\\" && i + 1 < src.length) {
      inToken = true;
      cur += src[i + 1];
      i += 2;
    } else if (/\s/.test(ch)) {
      if (inToken) tokens.push(cur);
      cur = "";
      inToken = false;
      i++;
    } else {
      inToken = true;
      cur += ch;
      i++;
    }
  }
  if (inToken) tokens.push(cur);
  return tokens;
}

export class CurlParseError extends Error {}

/** Parse a cURL command into a request. Supports the common flags; unknown flags are ignored. */
export function parseCurl(command: string): RequestItem {
  const tokens = tokenizeShell(command.trim());
  if (!tokens.length || !/^curl(\.exe)?$/i.test(tokens[0])) throw new CurlParseError("The command must start with “curl”.");

  let method: string | undefined;
  let url = "";
  const headers: { key: string; value: string }[] = [];
  const dataParts: string[] = [];
  const formParts: { key: string; value: string; file?: string; type?: string }[] = [];
  let basic: string | undefined;
  let forceGet = false;

  const takesValue = new Set([
    "-o",
    "--output",
    "-A",
    "--user-agent",
    "-e",
    "--referer",
    "--connect-timeout",
    "-m",
    "--max-time",
    "--retry",
    "-w",
    "--write-out",
    "--cert",
    "--key",
    "--cacert",
    "-x",
    "--proxy",
    "-c",
    "--cookie-jar",
    "--resolve",
  ]);

  for (let i = 1; i < tokens.length; i++) {
    const t = tokens[i];
    const next = () => {
      i++;
      if (i >= tokens.length) throw new CurlParseError(`Missing value for ${t}`);
      return tokens[i];
    };
    if (t === "-X" || t === "--request") method = next().toUpperCase();
    else if (t.startsWith("-X") && t.length > 2) method = t.slice(2).toUpperCase();
    else if (t === "-H" || t === "--header") {
      const h = next();
      const idx = h.indexOf(":");
      if (idx > 0) headers.push({ key: h.slice(0, idx).trim(), value: h.slice(idx + 1).trim() });
    } else if (["-d", "--data", "--data-raw", "--data-binary", "--data-ascii", "--data-urlencode", "--json"].includes(t)) {
      const v = next();
      dataParts.push(v);
      if (t === "--json") {
        headers.push({ key: "Content-Type", value: "application/json" }, { key: "Accept", value: "application/json" });
      }
    } else if (t === "-F" || t === "--form" || t === "--form-string") {
      const v = next();
      const eq = v.indexOf("=");
      const key = eq < 0 ? v : v.slice(0, eq);
      let value = eq < 0 ? "" : v.slice(eq + 1);
      if (t !== "--form-string" && value.startsWith("@")) {
        const [file, ...rest] = value.slice(1).split(";");
        const type = rest.find((x) => x.startsWith("type="))?.slice(5);
        formParts.push({ key, value: "", file, type });
      } else {
        if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1);
        formParts.push({ key, value });
      }
    } else if (t === "-u" || t === "--user") basic = next();
    else if (t === "-b" || t === "--cookie") headers.push({ key: "Cookie", value: next() });
    else if (t === "-G" || t === "--get") forceGet = true;
    else if (t === "-I" || t === "--head") method = "HEAD";
    else if (t === "--url") url = next();
    else if (takesValue.has(t)) next();
    else if (t.startsWith("-")) continue;
    else if (!url) url = t;
  }

  if (!url) throw new CurlParseError("No URL found in the cURL command.");

  const req = newRequest({
    name:
      url
        .replace(/^https?:\/\//, "")
        .split("?")[0]
        .slice(0, 60) || "Imported request",
  });
  req.headers = headers.map((h) => kv(h.key, h.value));

  if (forceGet && dataParts.length) {
    url += (url.includes("?") ? "&" : "?") + dataParts.join("&");
    dataParts.length = 0;
  }

  const finalMethod = (method ?? (dataParts.length || formParts.length ? "POST" : "GET")) as HttpMethod;
  req.method = (HTTP_METHODS as readonly string[]).includes(finalMethod) ? finalMethod : "GET";
  req.url = url;
  req.params = paramsFromUrl(url, []);
  req.pathVariables = syncPathVariables(url, []);

  const contentType = headers.find((h) => h.key.toLowerCase() === "content-type")?.value ?? "";
  if (formParts.length) {
    req.body = {
      ...emptyBody(),
      mode: "form-data",
      formData: formParts.map((f): FormField => ({
        id: newId(),
        key: f.key,
        value: f.value,
        enabled: true,
        kind: f.file ? "file" : "text",
        ...(f.file ? { fileName: f.file, fileType: f.type } : {}),
      })),
    };
  } else if (dataParts.length) {
    const data = dataParts.join("&");
    if (/x-www-form-urlencoded/i.test(contentType) || (!contentType && /^[^{[<\s][^=\s]*=/.test(data) && !data.trim().startsWith("{"))) {
      req.body = {
        ...emptyBody(),
        mode: "urlencoded",
        urlencoded: data.split("&").map((pair) => {
          const eq = pair.indexOf("=");
          const k = eq < 0 ? pair : pair.slice(0, eq);
          const v = eq < 0 ? "" : pair.slice(eq + 1);
          const dec = (s: string) => {
            try {
              return decodeURIComponent(s.replace(/\+/g, " "));
            } catch {
              return s;
            }
          };
          return kv(dec(k), dec(v));
        }),
      };
    } else {
      const trimmed = data.trim();
      const lang =
        /json/i.test(contentType) || trimmed.startsWith("{") || trimmed.startsWith("[")
          ? "json"
          : /xml/i.test(contentType) || trimmed.startsWith("<")
            ? "xml"
            : "text";
      let raw = data;
      if (lang === "json") {
        try {
          raw = JSON.stringify(JSON.parse(data), null, 2);
        } catch {
          /* keep as typed */
        }
      }
      req.body = { ...emptyBody(), mode: "raw", raw, rawLanguage: lang };
    }
  }

  if (basic !== undefined) {
    const idx = basic.indexOf(":");
    req.auth = { type: "basic", basic: { username: idx < 0 ? basic : basic.slice(0, idx), password: idx < 0 ? "" : basic.slice(idx + 1) } };
  } else {
    const authHeader = req.headers.find((h) => h.key.toLowerCase() === "authorization");
    if (authHeader && /^bearer\s+/i.test(authHeader.value)) {
      req.auth = { type: "bearer", bearer: { token: authHeader.value.replace(/^bearer\s+/i, "") } };
      req.headers = req.headers.filter((h) => h !== authHeader);
    } else {
      req.auth = { type: "none" };
    }
  }
  return req;
}
