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
- **Templates are read-only.** "Save copy…" saves an edited request into the user's own collection, and "Fork collection" copies a whole collection. *(Superseded by D27: the library is now editable per user.)*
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

- **Unit (Vitest, 67 tests after round 2):** variables, URL/params, request preparation and auth inheritance, cURL generation/parsing, environment and Postman import, OpenAPI conversion, SSRF guard, rate limit, session signing, capture paths.
- **End-to-end (Playwright, 15 tests after round 2):** first-run seeding, send + inspect, copy cURL, paste cURL, environment JSON import, **automatic IMS token + AEP headers**, save into a new collection. `/api/proxy` is mocked, so the tests need no network or Adobe credentials.
- **Windows note:** Vitest loads two copies of its runner when started from a lower-case drive path (`c:\…`). `npm test` therefore goes through `scripts/vitest.mjs`, which normalises the working directory.

## D14 — Things deliberately left out of v1

- Cloud sync, accounts and team sharing (decision: single user, browser storage).
- Legacy Adobe JWT auth (deprecated).
- Pre-request/test scripts, collection runner, GraphQL/WebSocket support. These are listed as proposals in the README roadmap.

---

## 2026-12-04 — Round 2: follow-up features chosen by the user

The user picked: **AEP helpers**, **code snippets + OpenAPI import**, **collection runner**, and asked that *"the access_token generated is saved automatically in environment variables for any AEP Developer project, based on the environment selected"*.

## D15 — Tokens belong to the environment that was active when the request started

- **Decision:**
  - `executeRequest()` captures the active environment id when a send starts. Token storage and captures write to **that** environment, even if the user switches environments while the request is in flight.
  - `setVariableValue` takes an explicit `environmentId`.
  - When a cached token is reused, the environment's `{{ACCESS_TOKEN}}` is synced too. This covers two environments for the same project.
  - Captured variables whose names look sensitive (`*token*`, `*secret*`, `*password*`) are marked secret.
- **Multiple projects:** "New AEP environment (from template)" is in the environment switcher, the Environments panel and the AEP tools menu. Each environment is one Developer Console project with its own credentials. The token cache is keyed by IMS host + client id + scopes, so projects never share a token.
- **Why:** This is the user's requirement. It also prevents a subtle bug: the earlier version wrote the token into whichever environment was active when the *response* arrived.

## D16 — One request pipeline for tabs, runner and helpers

- **Decision:** `src/lib/execute.ts` exposes `executeRequest(options)`. It resolves auth, fetches or refreshes tokens, prepares, sends, applies captures and records history, and it accepts:
  - an explicit environment,
  - a collection context override (used by the AEP helpers),
  - **data variables**: a new highest-precedence layer for runner data rows.

  `sendTab()` is now a thin wrapper around it.
- **Why:** The runner and the AEP helpers must behave exactly like a manual send: same inheritance, same token handling, same headers.

## D17 — AEP helpers

> **Superseded by D30 (2026-12-05):** the sandbox switcher, the Tools menu, the Query Service editor and the schema browser were removed at the user's request. The token indicator remains, generalised to any token.

- **Placement:** Sandbox switcher and token indicator in the top bar (visible when the active environment has `CLIENT_ID` and `IMS_ORG`; hidden below tablet width). A **Tools** menu holds the Query Service editor, the schema browser and "New AEP environment".
- **Sandbox listing:** Uses `GET /data/foundation/sandbox-management/` (sandboxes available to the credential) and falls back to the admin listing. Results are cached per environment and credential. You can also type a sandbox name directly.
- **Query Service:** Adobe's REST API cannot return rows for batch SELECT queries; rows are only available over the PostgreSQL wire protocol. So the editor offers:
  1. **Batch**: `POST /queries`, then poll `GET /queries/{id}` until a terminal state, showing duration, row count, CTAS/INSERT flags and errors, plus a recent-queries list.
  2. **Accelerated store**: `POST /accelerated-queries`, which returns rows that are shown in a table.

  The limitation is stated in the UI. A server-side `pg` bridge is on the roadmap.
- **Schema browser:** Lists schemas with `Accept: application/vnd.adobe.xed-id+json` (paginated) and loads details with `application/vnd.adobe.xed-full+json; version=1`. Fields render as a filterable tree with copy-path; "Open as request" creates a normal tab.
- **Implementation:** `src/lib/aep-client.ts` builds requests against a virtual collection (Adobe IMS auth + standard AEP headers), so the helpers reuse the same pipeline and the token lands in the active environment.

## D18 — Code snippets

- **Languages:** cURL, fetch, axios, Python `requests`, Java `HttpClient`, Go `net/http`, PowerShell.
- **Input:** The fully prepared request, including inherited headers and auth.
- **Variable modes:** keep secrets as `{{vars}}` (default), resolve everything, or keep all placeholders.
- **Multipart and binary bodies:** These are generated where the language has a simple idiom (fetch / axios / Python / PowerShell). Otherwise the snippet contains a comment instead of incorrect code. The last language used is remembered in `localStorage`.

## D19 — OpenAPI import for any API

- **Decision:** The import dialog auto-detects OpenAPI 3 / Swagger 2 in JSON **or YAML**. The spec can be pasted, dropped, or **fetched by URL through the proxy**, which avoids CORS and keeps the SSRF protection. The AEP converter is reused, with every server origin mapped to a `{{baseUrl}}` collection variable (relative servers are prefixed).
- **Auth mapping:** The first global (or first declared) security scheme becomes collection auth with matching secret variables. http bearer → Bearer `{{token}}`, basic → `{{username}}`/`{{password}}`, apiKey → API key `{{apiKey}}`, oauth2 client credentials → OAuth 2.0 with the spec's token URL.
- `yaml` moved from devDependencies to dependencies because it is now used in the browser.

## D20 — Collection runner

- **Scope:** A whole collection or a single folder (context menus, command palette), with per-request checkboxes, iterations (1–1000), delay, and stop-on-first-failure.
- **Data files:** CSV (RFC 4180: quotes, escaped quotes, CRLF, embedded newlines, BOM) or a JSON array of objects. Each row is one iteration; its columns become the highest-precedence variables.
- **Pass/fail:** HTTP status < 400 and no transport error. Assertions arrive with test scripts (roadmap).
- **Side effects are intentional:** Captures and tokens update the environment during the run, so chained flows work (token → create → read). Runs are not written to history, to avoid flooding it. Results can be exported as JSON.

---

## 2026-12-04 — Round 3: personal accounts with sync across devices

The user wants every person to set their own password and see their collections, environments and changes on any machine (User 1 on laptop 1 and laptop 2; User 2 separately). No GitHub or Google account, and no paid plans.

| Question | Decision |
|---|---|
| Database | **Neon Postgres**, free plan, connected from Vercel → Storage |
| Who can sign up | Anyone with the **invite code** (`FERRY_INVITE_CODE`) |
| Secrets | Synced, **encrypted by the server** (`FERRY_ENCRYPTION_KEY`) |
| Forgotten password | A **recovery code** shown once at sign-up |

## D21 — Three sign-in modes, chosen by configuration

- **Accounts** when `DATABASE_URL` (or `POSTGRES_URL`) is set.
- **Shared password** when only `FERRY_PASSWORD` is set (the previous behaviour, unchanged).
- **Open** otherwise.
- **Why:** The live deployment keeps working until the database is connected. Local development needs no setup, and `FERRY_LOCAL_DB=file` gives accounts without Postgres (used by the end-to-end tests).

## D22 — Credentials and sessions

- **Usernames:** case-insensitive and unique, 3–32 characters `[a-z0-9._-]`. **Passwords:** at least 8 characters.
- **Hashing:** passwords and recovery codes are stored as **scrypt** hashes (N=16384, r=8, p=1, 16-byte salt). Login compares against a dummy hash when the user doesn't exist, so timing doesn't reveal which usernames exist.
- **Recovery codes:** 20 characters from an unambiguous alphabet (~100 bits). A code works once; using it issues a new one.
- **Sessions:** an HMAC-signed cookie `{uid, sessionVersion, exp}`, HttpOnly, SameSite=Lax, Secure in production, lasting 30 days.
  - The proxy file checks the signature, so page loads cost no database round-trip.
  - Data endpoints also check `sessionVersion` against the database. Changing or resetting a password bumps it, which signs out every other device.
- **Rate limits** per IP: sign-up 5 per 10 minutes, sign-in 10 per minute, recovery 5 per 10 minutes. All configurable.
- **Alternatives:** GitHub/Google OAuth (the user has no such accounts to rely on); a hosted auth service (more setup, possibly paid).

## D23 — Storage and encryption

- **Tables:** `ferry_users` and `ferry_workspaces` (one row per user: encrypted blob plus `revision`). They're created on first use, so there are no migration scripts.
- **Encryption:** the workspace JSON is **gzip-compressed, then encrypted with AES-256-GCM**. The key comes from `FERRY_ENCRYPTION_KEY` (a 32-byte hex/base64 value, or a passphrase hashed into a key). The **user id is bound as additional authenticated data**, so a blob can't be moved between accounts.
- **Driver:** `@neondatabase/serverless` over HTTPS. It fits Vercel functions, with no connection pool to manage.
- **Dev-only file store:** marked so the bundler doesn't trace the whole project into the function bundle.

## D24 — Sync model: last-saved revision with explicit conflicts

- **Local copy:** the browser keeps a per-user copy in IndexedDB (`ferry-workspace:<userId>`), so the app opens instantly and works offline.
- **Saving:**
  - changes upload 1.5 s after the last edit, with the revision they're based on;
  - the server saves only if that revision is still current (optimistic concurrency) and otherwise answers 409 with its copy;
  - the user then picks *keep this device* or *use the other device's copy*.
- **Picking up changes:** other devices check when the tab becomes visible, every minute, and when the network comes back.
- **Why a whole-workspace document:** one user rarely edits on two devices at the same second. A single encrypted document is simple, private and cheap. Field-level merging (CRDTs) would be far more complex for little gain here.
- **Synced:** collections, environments (incl. secrets), globals, open tabs, the last 50 history entries, tokens and settings. **Per device:** sidebar tab, expanded folders, panel sizes. Syncing layout made a second device open on the wrong sidebar tab.
- **First sign-in in a browser that already has work:** Ferry offers to move that work into the account.
- **Sign-out:** flushes pending changes (it warns if they can't be uploaded), then removes the browser's copy. That's safer on shared machines, and the data is on the server anyway.

## D25 — Auth pages under Next.js 16

- **Suspense:** pages that read configuration per request call `connection()` inside `<Suspense>`, as Cache Components requires.
- **Uncontrolled forms:** form values are read with `FormData` on submit, so typing or autofill before the page finishes loading isn't lost.
- **Unique ids:** field ids come from `useId()`. Next.js keeps recently visited pages mounted but hidden, and duplicate ids made a label point at the hidden sign-in page's field.
- **Full page loads** after sign-in and sign-out (`hardNavigate`) reset all in-memory per-user state.

## D26 — Testing accounts

- **Unit tests:** hashing, recovery codes, encryption (including the user-binding and wrong-key cases), signed sessions (tampering, expiry, key rotation), the file store's revision checks, and the sync decision table.
- **End-to-end:**
  - The suite now runs in accounts mode, and every test signs up its own user.
  - New tests cover: sign-up in the browser with the recovery-code step, a wrong invite code, **two laptops** (separate browser contexts) seeing the same collections and environment values in both directions, users isolated from each other, the conflict dialog, password reset with the recovery code (old password and reused code rejected), sign-out clearing the local copy and sign-in restoring it, and protected endpoints returning 401.
- **Not tested:** the Postgres store against a real Neon database. It follows the same contract as the file store, and it gets its first real run when Neon is connected.

## D27 — Editable AEP library, per user (copy-on-write)

- **What users get:** every change to an AEP library collection (requests, params, folders, auth, headers, variables) can be saved. New accounts start from the default library.
- **How:** library collections are still served from the static files in `public/aep/` (about 1 MB, loaded per collection on demand). The first edit to a collection stores the user's own copy, with the same id and `library: true`, in their workspace, so it is synced and encrypted like any other collection. Untouched collections cost nothing in the database.
- **Why not copy the whole library into every account:** it would add about 1 MB to each workspace and to every sync, and users would never receive library updates.
- **UI:** the copy stays in the AEP library section and is marked *edited*. **Reset to default** removes it: clean tabs show the default again, and tabs with unsaved edits stay open. **Duplicate** copies a collection into *My collections*.
- **Trade-off:** an edited collection doesn't pick up later updates to Ferry's bundled library until it is reset.
- **Path variables** have no enable checkbox, because they are always applied. An empty one shows a warning, since it can silently reach a different endpoint.

---

## 2026-12-05 — Round 4: feedback from using the live deployment

The user asked for: environment colours with an indicator, generated UTC / epoch / UUID values for a chosen attribute, per-scope variable colours, a clearer Save state, resizable table columns, editable inherited headers, a fix for the long-cURL import (plus naming and saving it into a collection), token timers that appear immediately (including for an SFMC token), removing the Sandbox and Tools options, and a Data Landing Zone collection.

## D28 — Environment colours

- **Decision:** an environment can have one of nine named colours (`Environment.color`, a key into `src/lib/env-colors.ts`). While it is active, a 3 px strip in that colour runs across the top of the window and the environment switcher is tinted. The colour is set from the environment dialog (*Colour*) or the sidebar's ⋯ menu, and travels with export, workspace backup, duplicate and sync.
- **Alternatives:** free-form colour picker; colouring the whole top bar.
- **Why:** named colours keep contrast acceptable in light and dark themes. A strip plus a tinted switcher is visible from anywhere without overwhelming the UI — the common "red = production" convention.

## D29 — Variable colours by scope

- **Decision:** `VarEntry` now records its `kind` (environment / collection / global / data), and highlighting uses it: environment blue, collection orange, global green; dynamic stays purple and unresolved red. The same colours mark the variable dialogs (left border and a scope label) and the sidebar's precedence legend.
- **Why:** the user wanted to tell at a glance where a value comes from. Colouring by the *winning* scope matches what is actually sent.

## D30 — Sandbox switcher and Tools menu removed

- **Decision:** removed the sandbox switcher, the Tools menu, the Query Service editor and the XDM schema browser, with their dialogs, command-palette entries, the `aepCall` / `listSandboxes` helpers and their end-to-end tests. *New AEP environment* stays in the environment switcher and sidebar. Changing sandbox is done through `{{SANDBOX_NAME}}`, or per request by overriding the inherited `x-sandbox-name` header (D33).
- **Why:** the user asked for these options to be removed. Deleting the code, rather than hiding the buttons, avoids maintaining features nobody can reach.

## D31 — Token timers for any token, shown immediately

- **Problem 1:** AEP's *Get access token* is a plain request with a capture, so the token never entered the token cache, and the timer appeared only after another API call fetched a token through Adobe IMS auth.
- **Problem 2:** the timer was AEP-only (it needed `CLIENT_ID` and `IMS_ORG` in the environment), so an SFMC token never showed one.
- **Decision:** a new synced workspace map, `tokenTimers`, holds one timer per (environment, token variable). Timers are recorded when OAuth 2.0 / Adobe IMS auth fetches or reuses a token, and when **any** successful response contains `access_token` (or `accessToken`) and `expires_in`. The variable comes from a capture of `access_token`, if there is one. The top-bar indicator shows for the active environment whenever it has a timer, or when it is an AEP environment. It counts down every 5 seconds, switches to seconds in the last two minutes, and offers *Get new token*, which re-runs the auth fetch or re-sends the saved request.
- **Staleness:** a timer stores the token's last 8 characters. If the variable no longer ends with them (a token pasted by hand), the timer is hidden.
- **Alternatives:** decoding JWT `exp` claims (many tokens, SFMC's included, are opaque); requiring OAuth 2.0 auth for every token.
- **Related fix:** `Ctrl+Enter` in the URL box sent the request twice (the URL box's Enter handler and the global shortcut both fired; the first send was aborted but had already reached the server). For token endpoints that issued two tokens. The URL box now leaves `Ctrl/⌘+Enter` to the global shortcut.

## D32 — Save button shows the request's state

- **Decision:** with unsaved changes, the button is filled (primary) and reads **Save**, with an amber dot. When clean, it is a quiet ghost button reading **Saved** with a green check. A tooltip says which, and the accessible name is "Save" or "Saved".
- **Why:** the previous outline button only changed its border tint, which users did not notice.

## D33 — Inherited headers can be changed per request

- **Decision:** `RequestItem.headerOverrides` maps a lower-case header name to `{ value?, disabled? }`. In the Headers tab, the inherited table is editable: keys are fixed, values can be edited, and a checkbox turns a header off for this request. Changed rows say so, and can be reset one by one or all together. `prepareRequest` applies the overrides, so sending, cURL and code snippets agree. A request header with the same name still wins, as before.
- **Alternatives:** copying the header into the request's own headers on edit. That duplicates rows, and can't express "don't send this header".
- **Why:** the collection keeps its value for every other request, and the change is visible where the header is shown.

## D34 — Generating UTC time, epoch time and UUIDs for a chosen attribute

- **Rows:** every editable key/value row (params, path variables, headers, form fields, x-www-form-urlencoded, variables) has a ✨ menu titled *Generate for `<key>`*, so the target is explicit.
- **JSON bodies:** a *Generate* button lists every attribute by path (e.g. `events[0].timestamp`) with its current value. The attribute under the editor's cursor is preselected.
- **Choices:** UTC time as `YYYY-MM-DDTHH:MM:SSZ`, epoch seconds, epoch milliseconds, or a UUID. Each can be a **fixed value made now**, or a dynamic `{{$variable}}` that makes a **new value on every send**. New dynamic variables: `$utcTimestamp`, `$epoch`, `$epochMs`.
- **Body edits:** a small tolerant JSON scanner (`src/lib/json-locate.ts`) finds the attribute's exact text span and replaces only that, so the user's formatting is kept. Bare `{{vars}}` are accepted as values. Epoch values are written as numbers unless the attribute currently holds a string.
- **Why:** AEP payloads (streaming ingestion, XDM `_id` / `timestamp`) need fresh ids and times. A fixed value suits one-off tests; a dynamic one suits repeated sends.

## D35 — Resizable table columns and a usable cURL import

- **Columns:** drag the right edge of the key or value column header to resize, and double-click to reset. Widths are kept per table kind (params, headers, variables, body) in `localStorage`, as layout is per device (D24).
- **cURL import:**
  - **Cause:** the textarea grew with its content (`field-sizing: content`), so a long command pushed the dialog's buttons off screen.
  - **Fix:** the dialog has a maximum height with a scrolling middle, and the textarea has a fixed, resizable height.
  - **New:** a live preview (method, URL, header count), a request name, and *Save to a collection* with the same collection/folder picker as *Save as*.

## D36 — Data Landing Zone collection

- **Checked first:** the library had no DLZ requests; only the DLZ destination's connection spec id appears inside the Destinations collection's description.
- **Decision:** a hand-written **Data Landing Zone (DLZ) API** collection, with:
  - a **DLZ Source** folder: landing zone, credentials, refresh, explore, preview, `determineProperties`, create source connection;
  - a **DLZ Destination** folder: credentials and refresh with `type=dlz_destination`.

  Every request comes from one of the two Experience League pages the user gave, and links to it. The source connection spec id and an example file path are collection variables. *Create a source connection* captures the new id.
- **Generator:** `scripts/aep-curated.ts` holds hand-written collections, for APIs Adobe documents as tutorials rather than OpenAPI specs. `npm run aep:import -- --curated-only` rebuilds them and Getting Started without downloading every spec, and merges them into `index.json`. Ids are deterministic, like the generated collections.
- **Not included:** the destination's activation and dataset-export calls. They are generic Flow Service destination calls, documented in separate tutorials and already in the Flow Service – Destinations collection.

## D37 — One Import, one New environment

- **Asked:** there were too many places to add environments and import cURL.
- **Before:**
  - **New environment** had three items in the environment switcher, two in the sidebar's + menu, plus a sidebar import button and an item in the *New* menu, each with its own prompt.
  - **Import cURL** had its own dialog, opened from the *New* menu, the request editor's cURL menu and the command palette, next to a separate *Import*.
- **Decision:**
  - **Import:** a single **Import** dialog with two tabs: *File, URL or JSON* and *cURL command*. A cURL command pasted on the first tab switches to the second.
  - **New environment:** a single **New environment** dialog with *Blank*, *AEP template* and *Import*.
- **Entry points:**
  - The *New* menu has *Environment…* and *Import…*.
  - The environment switcher has *New environment…*.
  - The sidebar has one **+**.
  - The command palette has *New environment…* and *Import…*.
  - The request editor's cURL menu only copies.
  - The environment editor keeps *Import JSON*, which merges into that environment.

## D38 — Date-times in a chosen time zone

- **Decision:** the Generate menus (per row and for body attributes) have a **Time zone** choice next to the values. It defaults to UTC, lists the device's zone next, then every IANA zone, and is remembered in settings (`generateTimeZone`).
- **Format:**
  - UTC stays `YYYY-MM-DDTHH:MM:SSZ`.
  - Other zones are ISO 8601 with their offset, e.g. `2026-12-05T20:00:00+05:30`, which APIs can parse without guessing the zone.
- **Dynamic:** a new dynamic variable `{{$datetime:<IANA zone>}}` makes that zone's time on every send. An unknown zone is shown as unresolved.
- **Zone names:** browsers list some zones under their old names (`Asia/Calcutta`), so the list shows the current ones (`Asia/Kolkata`).

## D39 — The sidebar collapses to a rail

- **Cause:** the section tabs could not shrink below their labels, so a narrow sidebar pushed *History* out of view.
- **Decision:**
  - **Tabs:** they shrink. Below 340 px the inactive ones show only their icon, with a tooltip.
  - **Collapse:** the sidebar collapses to a 44 px **rail** of section icons, not to nothing. Collapsing happens by dragging it narrow, its new collapse button or `Ctrl/⌘+B`. Clicking a rail icon reopens it on that section.
  - **Width:** the default width is 340 px.
