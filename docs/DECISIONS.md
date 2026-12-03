# Design decisions

A running log of the decisions behind Ferry. Each entry records what was decided, what else was considered, and why.

---

## 2026-12-04 — Answers to the open questions

| Question | Decision |
|---|---|
| Name | **Ferry** — "carries your requests across and brings responses back". Checked against Postman, Insomnia, Hoppscotch, Bruno, Thunder Client, Paw/RapidAPI, Apiary and Requestly. |
| Persistence | **Browser only** (IndexedDB). No accounts or database in v1. JSON export/import moves data between devices. |
| Access | **Password gate** via the `FERRY_PASSWORD` environment variable. |
| AEP coverage | **All published AEP APIs** (28 specs → 29 collections incl. "Getting Started"). |
| AEP auth | **OAuth Server-to-Server + paste-a-token.** Legacy JWT left out (Adobe has deprecated it). |
| Postman | **Import** Postman v2.0/v2.1 collections and Postman environments. Export uses Ferry's own JSON format. |
| Branding | Neutral slate/zinc with a **teal** accent; light and dark themes. |
| Users | **Single user.** Sharing is by exporting / importing JSON. |

---

## D1 — Tech stack: Next.js 16 (App Router) + TypeScript + Tailwind v4 + shadcn/ui

- **Decision:** Next.js with route handlers for the proxy, shadcn/ui (Radix base) for accessible components, Tailwind v4 for styling, CodeMirror 6 for editors, Zustand for state, Zod for validation, `react-resizable-panels` for the layout.
- **Alternatives:** Vite SPA + a separate serverless function; Remix; Monaco instead of CodeMirror.
- **Why:** One project deploys to Vercel with both the UI and the proxy. CodeMirror is far lighter than Monaco and has folding, search and bracket matching built in. shadcn components are copied into the repo (`src/components/ui`), so there is no UI-library lock-in.
- **Next 16 specifics:** middleware is now `src/proxy.ts` (Node runtime). `cacheComponents` is on, so request-dependent route handlers call `connection()` (see `/api/auth/status`).

## D2 — Persistence: Zustand + IndexedDB with debounced writes

- **Decision:** The whole workspace (collections, environments, globals, open tabs, history, token cache, settings) is one persisted Zustand store in IndexedDB (`idb-keyval`). Writes are debounced (400 ms) and flushed when the page is hidden or unloaded.
- **Alternatives:** `localStorage` (5 MB limit, synchronous); Dexie with normalised tables.
- **Why:** IndexedDB has room for large collections and history. One store keeps the code simple, and debouncing stops typing from re-serialising the workspace on every keystroke. Dexie would only pay off with cloud sync or very large datasets.
- **Consequence:** Data lives in one browser profile. The Settings dialog offers a full workspace backup (with or without secrets) and restore.

## D3 — All requests go through a server proxy by default

- **Decision:** `POST /api/proxy` takes `{method, url, headers, body, timeoutMs, followRedirects}` and returns status, headers, base64 body, size and timing. A "direct" mode (browser `fetch`) is available in Settings.
- **Why:** Browsers block most cross-origin API calls (AEP included) and hide response headers that are not CORS-exposed. Server-side, Ferry can show *all* response headers, and the *exact* request headers sent.
- **Implementation choices:**
  - Uses undici's low-level `request()` (not `fetch`), so no hidden headers such as `sec-fetch-mode` are added. The "Request" tab lists exactly what was sent: user headers plus `Host`, `Content-Length` and three documented defaults (`User-Agent`, `Accept`, `Accept-Encoding`).
  - Redirects are followed manually (max 10). Every hop is re-validated. `Authorization`, `Cookie` and `x-api-key` are dropped when a redirect changes origin.
  - gzip / deflate / br / zstd responses are decompressed by the proxy.
  - Limits: 4 MB request body, 3 MB response body (configurable; truncation is flagged in the UI). Vercel functions cap payloads at ~4.5 MB, and base64 adds ~33%.
  - Multipart bodies are built by hand, so the boundary and every byte are known.

## D4 — SSRF protection and abuse limits

- **Decision:**
  - Only `http`/`https` URLs are proxied.
  - Literal private, loopback, link-local, CGNAT, multicast and reserved IPs are rejected, as are `localhost`, `*.local` and `*.internal`.
  - A custom DNS `lookup` on the outbound agent checks **every resolved address at connect time**, which also defeats DNS rebinding.
  - An in-memory per-IP rate limit applies (120 requests/minute by default).
- **Escape hatch:** `FERRY_ALLOW_PRIVATE_NETWORKS=true` for local development only.
- **Why:** A request-forwarding endpoint on the public internet is an SSRF and abuse target. Verified manually: `127.0.0.1`, `169.254.169.254`, `10.0.0.1`, `file://` and `localtest.me` (which resolves to `::1`) are all blocked.
- **Known limit:** On serverless, the rate limit applies per instance, so it limits bursts rather than enforcing a global quota. Use Vercel's WAF / Firewall rules for stronger guarantees.

## D5 — Password gate (`FERRY_PASSWORD`)

- **Decision:**
  - When `FERRY_PASSWORD` is set, `src/proxy.ts` requires a session cookie on every page and API route, except `/login`, `/api/auth/*` and static assets.
  - The cookie value is an HMAC derived from the password (or from `FERRY_SESSION_SECRET`). It is `HttpOnly`, `SameSite=Lax`, `Secure` in production, and lasts 30 days.
  - The password check runs in constant time, and login attempts are rate-limited to 10 per minute.
- **Alternatives:** Vercel Deployment Protection (needs a paid plan for production URLs); full SSO.
- **Why:** It is simple, free, and protects the proxy as well as the UI. Changing the password signs everyone out. With no password set the app is open, which is convenient locally; the README warns against deploying it that way.

## D6 — AEP collections generated from Adobe's OpenAPI specs

- **Source:** `AdobeDocs/experience-platform-apis` → `static/swagger-specs/*.yaml`. These are the exact files the reference pages at developer.adobe.com/experience-platform-apis render. All 28 are imported: 596 requests.
- **Generator:** `scripts/import-aep-specs.ts` (run with `npm run aep:import`) uses the pure converter `src/lib/openapi/convert.ts`. The converter handles both **OpenAPI 3** and **Swagger 2.0** (Schema Registry is still 2.0). Output goes to `public/aep/*.json` and is committed, so the app works offline. It is lazy-loaded per collection.
- **Mapping rules:**
  - Servers → environment variables: `platform.adobe.io` → `{{PLATFORM_GATEWAY}}`, `reactor.adobe.io` → `{{REACTOR_GATEWAY}}`, `dcs.adobedc.net` → `{{DCS_GATEWAY}}`, `experience.adobe.io` → `{{EXPERIENCE_GATEWAY}}`.
  - One folder per tag, in the spec's tag order.
  - `{param}` path segments become `:param` path variables. A fixed query string inside a spec path (e.g. `?action=COMPLETE`) becomes enabled params.
  - Standard headers (`Authorization`, `x-api-key`, `x-gw-ims-org-id`, `x-sandbox-name`) are set once at **collection level**. Other required headers are kept per request. Missing `Accept` values are inferred from the description (e.g. `application/vnd.adobe.xed-id+json`, `application/vnd.api+json;revision=1`). Empty `Content-Type` / `Accept-Encoding` are dropped.
  - Request bodies use the spec's example, or a sample generated from the schema. Generated samples are flagged in the request docs.
  - Request ids are **deterministic** (hash of spec + method + path), so regenerating keeps open tabs and history links valid.
- **Templates are read-only.** "Save copy…" saves an edited request into the user's own collection, and "Fork collection" copies a whole collection.
- **Getting Started collection:** "Get access token" (with a capture into `{{ACCESS_TOKEN}}`), "List sandboxes" (connection check) and "List tenant schemas".

## D7 — Authentication model

- **Auth types:** none, bearer, basic, API key (header or query), OAuth 2.0 client credentials, and **Adobe IMS (OAuth Server-to-Server)**. Auth is inherited request → nearest folder → collection, and the UI shows where the effective auth comes from.
- **Adobe IMS:**
  - Calls `POST {IMS_HOST}/ims/token/v3` with `client_credentials`.
  - The token is cached per (host, client id, scopes) and refreshed 60 s before expiry. It is written into `{{ACCESS_TOKEN}}` (marked secret) so cURL exports and other tools can use it.
  - A 401 response discards the cached token.
  - With auto-fetch off, or with no client secret, the token variable is sent as-is. That is the "paste a token" mode.
- **Why:** This is Adobe's current recommended flow, and it needs nothing beyond the Developer Console credential. JWT credentials reached end-of-life and were excluded at the user's request.

## D8 — Variables

- **Precedence:** active environment > collection > globals. `{{NAME}}` works in the URL, params, path variables, headers, auth fields and bodies, and nested references resolve up to 5 levels deep.
- **Dynamic variables:** `{{$guid}}`, `{{$randomUUID}}`, `{{$timestamp}}`, `{{$isoTimestamp}}`, `{{$randomInt}}`.
- **Highlighting:** variables are coloured inline (resolved / unresolved / dynamic). Hovering shows the value (masked if secret) and its scope. Typing `{{` opens autocomplete.
- **Secrets:** masked in tables, never painted in the highlight overlay, and optionally stripped from exports. "Copy as cURL" offers *resolved*, *secrets kept as `{{vars}}`*, and *all `{{vars}}`*.
- **Sending with an unresolved variable in the URL is blocked** with a clear message. Unresolved variables elsewhere are listed as a note on the response.

## D9 — URL ⇄ params synchronisation

- **Decision:** The raw URL is the source of truth for enabled query params; the table mirrors it. Disabled params live only in the table. Values typed into the table have `&` and `#` (and `=` in keys) escaped, so the URL round-trips. At send time, keys and values are percent-encoded without double-encoding existing `%XX` escapes.

## D10 — Request chaining with "captures" instead of scripts (v1)

- **Decision:** Each request has a **Capture** tab. Rules copy a value from the JSON body (dot/bracket path), a header, or the status code into an environment, collection or global variable after the response arrives.
- **Alternatives:** Pre-request / test scripts in a JS sandbox, Postman-style.
- **Why:** Captures cover the common needs (tokens, ids from create calls) safely and simply. A sandboxed scripting engine is proposed as a follow-up feature.

## D11 — Keyboard shortcuts

- **Decision:** `Ctrl/⌘+Enter` send · `Ctrl/⌘+S` save · `Ctrl/⌘+K` command palette · `Ctrl/⌘+B` sidebar · `Ctrl/⌘+E` environment switcher · `Ctrl/⌘+Shift+C` copy cURL · **`Alt+T` new tab / `Alt+W` close tab** · `?` help.
- **Why the deviation from `Ctrl+T`:** Browsers reserve `Ctrl/⌘+T` and `Ctrl/⌘+W`; a web page cannot override them.

## D12 — UI structure

- Three panes: sidebar (Collections / Environments / History) · request editor · response viewer. Panel sizes are resizable and remembered. The response sits below the request or side by side (a setting).
- Tabs follow the "preview tab" pattern: a single click opens an italic preview tab that the next click replaces; editing or double-clicking keeps it open.
- On mobile (< 768 px) the sidebar becomes a drawer and the panes stack vertically.
- The workspace renders client-side only (`next/dynamic`, `ssr: false`) because all its data is in IndexedDB. This avoids hydration mismatches.

## D13 — Testing

- **Unit (Vitest, 56 tests):** variables, URL/params, request preparation and auth inheritance, cURL generation/parsing, environment and Postman import, OpenAPI conversion, SSRF guard, rate limit, session signing, capture paths.
- **End-to-end (Playwright, 7 tests):** first-run seeding, send + inspect, copy cURL, paste cURL, environment JSON import, **automatic IMS token + AEP headers**, save into a new collection. `/api/proxy` is mocked, so the tests need no network or Adobe credentials.
- **Windows note:** Vitest loads two copies of its runner when started from a lower-case drive path (`c:\…`). `npm test` therefore goes through `scripts/vitest.mjs`, which normalises the working directory.

## D14 — Things deliberately left out of v1

- Cloud sync, accounts and team sharing (decision: single user, browser storage).
- Legacy Adobe JWT auth (deprecated).
- Pre-request/test scripts, collection runner, GraphQL/WebSocket support. These are listed as proposals in the README roadmap.
