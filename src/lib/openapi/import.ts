import YAML from "yaml";
import { newId } from "../id";
import type { AuthConfig, Collection, TreeItem, Variable } from "../types";
import { baseUrlOf, convertOpenApi } from "./convert";

type Json = Record<string, unknown>;

/** Parse JSON or YAML and return it if it looks like an OpenAPI 3 / Swagger 2 document. */
export function parseOpenApiText(text: string): Json | null {
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    try {
      doc = YAML.parse(text, { maxAliasCount: -1 });
    } catch {
      return null;
    }
  }
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) return null;
  const d = doc as Json;
  const isSpec = (typeof d.openapi === "string" || typeof d.swagger === "string") && typeof d.paths === "object" && d.paths !== null;
  return isSpec ? d : null;
}

function variable(key: string, value: string, secret = false): Variable {
  return { id: newId(), key, value, enabled: true, ...(secret ? { secret: true } : {}) };
}

/** Map the first (preferably global) security scheme to an auth config plus the variables it needs. */
function authFromSpec(doc: Json): { auth: AuthConfig; variables: Variable[] } {
  const comps = (doc.components as Json | undefined)?.securitySchemes ?? doc.securityDefinitions;
  const schemes = (comps ?? {}) as Record<string, Json>;
  const global = Array.isArray(doc.security) ? (doc.security as Record<string, unknown>[]).flatMap((s) => Object.keys(s)) : [];
  const name = global.find((n) => schemes[n]) ?? Object.keys(schemes)[0];
  const s = name ? schemes[name] : undefined;
  if (!s) return { auth: { type: "none" }, variables: [] };

  const type = String(s.type ?? "").toLowerCase();
  const scheme = String(s.scheme ?? "").toLowerCase();
  if ((type === "http" && scheme === "bearer") || type === "openidconnect") {
    return { auth: { type: "bearer", bearer: { token: "{{token}}" } }, variables: [variable("token", "", true)] };
  }
  if ((type === "http" && scheme === "basic") || type === "basic") {
    return {
      auth: { type: "basic", basic: { username: "{{username}}", password: "{{password}}" } },
      variables: [variable("username", ""), variable("password", "", true)],
    };
  }
  if (type === "apikey") {
    return {
      auth: { type: "apikey", apikey: { key: String(s.name ?? "x-api-key"), value: "{{apiKey}}", addTo: s.in === "query" ? "query" : "header" } },
      variables: [variable("apiKey", "", true)],
    };
  }
  if (type === "oauth2") {
    const flows = (s.flows ?? {}) as Record<string, Json>;
    const tokenUrl = String(flows.clientCredentials?.tokenUrl ?? s.tokenUrl ?? "");
    return {
      auth: {
        type: "oauth2",
        oauth2: {
          tokenUrl: tokenUrl || "{{tokenUrl}}",
          clientId: "{{clientId}}",
          clientSecret: "{{clientSecret}}",
          scope: "",
          clientAuthentication: "body",
          tokenVariable: "ACCESS_TOKEN",
        },
      },
      variables: [variable("clientId", ""), variable("clientSecret", "", true), ...(tokenUrl ? [] : [variable("tokenUrl", "")])],
    };
  }
  return { auth: { type: "none" }, variables: [] };
}

function prefixUrls(items: TreeItem[], prefix: string): TreeItem[] {
  return items.map((it) =>
    it.kind === "folder" ? { ...it, items: prefixUrls(it.items, prefix) } : /^(\{\{|https?:\/\/)/i.test(it.url) ? it : { ...it, url: `${prefix}${it.url}` },
  );
}

/** Turn any OpenAPI document into an editable collection with a {{baseUrl}} variable. */
export function collectionFromOpenApi(doc: Json): Collection {
  const base = baseUrlOf(doc);
  const origin = base.match(/^(https?:\/\/[^/]+)/i)?.[1];
  const { auth, variables } = authFromSpec(doc);
  const col = convertOpenApi(doc, { idPrefix: newId("oas"), mapOrigin: () => "{{baseUrl}}" });
  col.id = newId("col");
  col.readOnly = false;
  col.createdAt = col.updatedAt = Date.now();
  col.auth = auth;
  col.variables = [variable("baseUrl", origin ?? "https://api.example.com"), ...variables];
  if (!origin) col.items = prefixUrls(col.items, "{{baseUrl}}");
  return col;
}
