/**
 * Generate Ferry collections from Adobe Experience Platform OpenAPI specs.
 *
 *   npm run aep:import            # download missing specs, then generate
 *   npm run aep:import -- --fresh # re-download every spec first
 *   npm run aep:import -- --curated-only # only rebuild Getting Started + hand-written collections (no downloads)
 *
 * Specs come from the official docs repo that powers
 * https://developer.adobe.com/experience-platform-apis/ (AdobeDocs/experience-platform-apis).
 * Output: public/aep/<slug>.json + public/aep/index.json (committed, so the app works offline).
 */
import fs from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { aepAuth, aepCollectionHeaders, aepEnvironmentVariables, AEP_ENVIRONMENT_NAME, mapAdobeOrigin } from "../src/lib/aep";
import { convertOpenApi, declaredHeaders, stableId } from "../src/lib/openapi/convert";
import { curatedCollections } from "./aep-curated";
import type { Collection, RequestItem } from "../src/lib/types";

const SPEC_BASE = "https://raw.githubusercontent.com/AdobeDocs/experience-platform-apis/main/static/swagger-specs";
const DOCS_BASE = "https://developer.adobe.com/experience-platform-apis/references";
const ROOT = path.resolve(__dirname, "..");
const CACHE_DIR = path.join(ROOT, "scripts", ".aep-specs");
const OUT_DIR = path.join(ROOT, "public", "aep");

/** Every API reference published on the AEP developer site. */
const SPECS = [
  "access-control",
  "ad-hoc-activation",
  "audit-query",
  "batch-ingestion",
  "catalog",
  "data-access",
  "data-distiller-auth",
  "data-hygiene",
  "data-prep",
  "dataset-service",
  "destination-authoring",
  "destinations",
  "flow-service",
  "identity-service",
  "mtls-service",
  "observability-insights",
  "policy-service",
  "privacy-service",
  "profile",
  "query-service",
  "reactor",
  "rtcdp-collaboration",
  "sandbox",
  "schema-registry",
  "segmentation",
  "sensei-machine-learning",
  "streaming-ingestion",
  "unified-tags",
];

async function download(slug: string, fresh: boolean): Promise<string> {
  const file = path.join(CACHE_DIR, `${slug}.yaml`);
  if (!fresh && fs.existsSync(file)) return fs.readFileSync(file, "utf8");
  const res = await fetch(`${SPEC_BASE}/${slug}.yaml`);
  if (!res.ok) throw new Error(`Download failed for ${slug}: HTTP ${res.status}`);
  const text = await res.text();
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.writeFileSync(file, text);
  return text;
}

function countRequests(items: Collection["items"]): number {
  return items.reduce((n, it) => n + (it.kind === "folder" ? countRequests(it.items) : 1), 0);
}

function gettingStarted(): Collection {
  const id = "aep-getting-started";
  const sid = (s: string) => stableId(`${id}|${s}`);
  const base = (name: string, partial: Partial<RequestItem>): RequestItem => ({
    kind: "request",
    id: `req_${sid(name)}`,
    name,
    method: "GET",
    url: "",
    params: [],
    pathVariables: [],
    headers: [],
    auth: { type: "inherit" },
    body: { mode: "none", raw: "", rawLanguage: "json", formData: [], urlencoded: [] },
    captures: [],
    ...partial,
  });

  return {
    id,
    name: "AEP – Getting Started",
    description:
      "Start here. Fill in the AEP environment (Client ID, Client Secret, IMS Org, Sandbox), then run “Get access token” — the token is stored in {{ACCESS_TOKEN}} automatically. Every AEP collection also fetches and refreshes the token on its own (Adobe IMS auth on the collection).",
    auth: aepAuth(),
    headers: aepCollectionHeaders((k) => sid(`h|${k}`), { sandbox: true }),
    variables: [],
    readOnly: true,
    createdAt: 0,
    updatedAt: 0,
    items: [
      base("Get access token (OAuth Server-to-Server)", {
        method: "POST",
        url: "{{IMS_HOST}}/ims/token/v3",
        auth: { type: "none" },
        body: {
          mode: "urlencoded",
          raw: "",
          rawLanguage: "json",
          formData: [],
          urlencoded: [
            { id: sid("gt"), key: "grant_type", value: "client_credentials", enabled: true },
            { id: sid("ci"), key: "client_id", value: "{{CLIENT_ID}}", enabled: true },
            { id: sid("cs"), key: "client_secret", value: "{{CLIENT_SECRET}}", enabled: true },
            { id: sid("sc"), key: "scope", value: "{{SCOPES}}", enabled: true },
          ],
        },
        captures: [{ id: sid("cap"), enabled: true, variable: "ACCESS_TOKEN", source: "body", path: "access_token", scope: "environment" }],
        description:
          "Requests an access token from Adobe IMS with the OAuth Server-to-Server (client credentials) flow. The `access_token` in the response is captured into the {{ACCESS_TOKEN}} environment variable (see the Capture tab).",
        docsUrl: "https://developer.adobe.com/developer-console/docs/guides/authentication/ServerToServerAuthentication/implementation/",
      }),
      base("List sandboxes (connection check)", {
        url: "{{PLATFORM_GATEWAY}}/data/foundation/sandbox-management/sandboxes",
        description: "A quick way to confirm your credentials, org and permissions work. Lists the sandboxes your integration can access.",
        docsUrl: `${DOCS_BASE}/sandbox/`,
      }),
      base("List tenant schemas", {
        url: "{{PLATFORM_GATEWAY}}/data/foundation/schemaregistry/tenant/schemas",
        headers: [{ id: sid("acc"), key: "Accept", value: "application/vnd.adobe.xed-id+json", enabled: true }],
        description: "Lists the XDM schemas defined in your organization (tenant container) for the current sandbox.",
        docsUrl: `${DOCS_BASE}/schema-registry/`,
      }),
    ],
    source: { kind: "aep", slug: "getting-started", specUrl: "", docsUrl: "https://developer.adobe.com/experience-platform-apis/" },
  };
}

type IndexEntry = { id: string; slug: string; name: string; description: string; requestCount: number; file: string; docsUrl: string };

/** Getting Started plus the hand-written collections (Adobe documents these as tutorials, not specs). */
function writeLocalCollections(): IndexEntry[] {
  const out: IndexEntry[] = [];
  const write = (slug: string, col: Collection) => {
    const file = `${slug}.json`;
    const n = countRequests(col.items);
    fs.writeFileSync(path.join(OUT_DIR, file), JSON.stringify(col));
    out.push({ id: col.id, slug, name: col.name, description: col.description ?? "", requestCount: n, file, docsUrl: col.source!.docsUrl });
    console.log(`✔ ${slug.padEnd(26)} ${String(n).padStart(4)} requests  ${col.name}`);
  };
  write("getting-started", gettingStarted());
  for (const { slug, collection } of curatedCollections()) write(slug, collection);
  return out;
}

function writeIndex(entries: IndexEntry[], generatedAt = new Date().toISOString()) {
  // Getting Started first, then alphabetical
  const first = entries.filter((e) => e.slug === "getting-started");
  const rest = entries.filter((e) => e.slug !== "getting-started").sort((a, b) => a.name.localeCompare(b.name));
  fs.writeFileSync(
    path.join(OUT_DIR, "index.json"),
    JSON.stringify({ generatedAt, source: "https://github.com/AdobeDocs/experience-platform-apis", collections: [...first, ...rest] }, null, 2),
  );
}

async function main() {
  const fresh = process.argv.includes("--fresh");
  fs.mkdirSync(OUT_DIR, { recursive: true });

  if (process.argv.includes("--curated-only")) {
    const local = writeLocalCollections();
    const existing = JSON.parse(fs.readFileSync(path.join(OUT_DIR, "index.json"), "utf8")) as { generatedAt: string; collections: IndexEntry[] };
    const ids = new Set(local.map((e) => e.id));
    writeIndex([...local, ...existing.collections.filter((e) => !ids.has(e.id))], existing.generatedAt);
    return;
  }

  const index: IndexEntry[] = writeLocalCollections();

  for (const slug of SPECS) {
    const text = await download(slug, fresh);
    const doc = YAML.parse(text, { maxAliasCount: -1 }) as Record<string, unknown>;
    const id = `aep-${slug}`;
    const declared = declaredHeaders(doc, ["x-sandbox-name"]);
    const docsUrl = `${DOCS_BASE}/${slug}/`;
    const collection = convertOpenApi(doc, {
      idPrefix: id,
      mapOrigin: mapAdobeOrigin,
      collectionHeaderNames: ["x-api-key", "x-gw-ims-org-id", "x-sandbox-name", "authorization"],
      collectionHeaders: aepCollectionHeaders((k) => stableId(`${id}|h|${k}`), { sandbox: declared.has("x-sandbox-name") }),
      auth: aepAuth(),
      docsUrl: (opId) => (opId ? `${docsUrl}#operation/${opId}` : docsUrl),
      source: { kind: "aep", slug, specUrl: `${SPEC_BASE}/${slug}.yaml`, docsUrl },
    });
    const file = `${slug}.json`;
    fs.writeFileSync(path.join(OUT_DIR, file), JSON.stringify(collection));
    const n = countRequests(collection.items);
    index.push({ id, slug, name: collection.name, description: collection.description ?? "", requestCount: n, file, docsUrl });
    console.log(`✔ ${slug.padEnd(26)} ${String(n).padStart(4)} requests  ${collection.name}`);
  }

  writeIndex(index);

  // Downloadable environment template (Ferry environment format)
  let n = 0;
  const envVars = aepEnvironmentVariables(() => `v${n++}`).map(({ key, value, secret, description }) => ({
    key,
    value,
    enabled: true,
    ...(secret ? { secret } : {}),
    description,
  }));
  fs.writeFileSync(
    path.join(OUT_DIR, "aep-environment.json"),
    JSON.stringify({ ferry: "environment", version: 1, environment: { name: AEP_ENVIRONMENT_NAME, variables: envVars } }, null, 2),
  );

  const total = index.reduce((s, c) => s + c.requestCount, 0);
  console.log(`\nGenerated ${index.length} collections, ${total} requests → public/aep/`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
