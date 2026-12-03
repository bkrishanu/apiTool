# Build Prompt — Web-Based API Client for Adobe Experience Platform (AEP)

> Paste everything below this line into the coding agent (e.g. Claude Code) as the task prompt.

---

## Role & goal

You are a senior full-stack engineer. Build a **web-based API client** (in the spirit of Postman / Insomnia / Hoppscotch) that lets a user compose HTTP requests, organise them into collections, manage environments, and inspect full request/response details. It must ship with **pre-loaded Adobe Experience Platform (AEP) API collections** and be **deployable to Vercel**.

The interface must look **modern and professional** — clean, dense where it needs to be, keyboard-friendly, with light and dark themes.

## Working rules (read first)

1. **Ask before you build.** Before writing any code, list your open questions (see "Open questions to raise" below plus anything else you find) and wait for my answers.
2. **Ask before every commit.** Do not run `git commit` or `git push` without my explicit approval for that specific commit. Never push until I say so.
3. **Record design decisions.** Maintain `docs/DECISIONS.md` as a running log: for each decision note the date, the decision, alternatives considered, and why. Update it as you go, not at the end.
4. **Propose extra features.** After the core is working, give me a prioritised list of additional features (see "Feature ideas" for a starting point) and let me choose what to build.
5. **Finish with a README.md** (see "Deliverables").
6. **Target repo:** `https://github.com/bkrishanu/apiTool.git` — the local folder is not yet a git repo. Initialise it and add the remote only when I approve.
7. Do not invent AEP endpoints. Source every pre-loaded request from Adobe's official documentation / OpenAPI specs and note the source.

## Name & branding

Propose **3–5 name options** with a one-line rationale each, checking that none clashes with an existing well-known API tool (Postman, Insomnia, Hoppscotch, Bruno, Thunder Client, Paw/RapidAPI, Apiary, Requestly, etc.). Once I pick one:

- Create a simple, distinctive **SVG favicon / logo mark** that works at 16×16 and in both themes.
- Generate `favicon.ico`, `icon.svg`, `apple-touch-icon.png` and a web manifest.

## Recommended tech stack (confirm or challenge)

| Concern | Proposal | Why |
|---|---|---|
| Framework | **Next.js (App Router) + TypeScript** | First-class on Vercel; gives us serverless API routes for the proxy |
| Styling / UI | **Tailwind CSS + shadcn/ui (Radix)** | Professional, accessible components; easy theming |
| Icons | lucide-react | Matches shadcn |
| Code editors | **CodeMirror 6** (or Monaco) | JSON body editing, syntax highlighting, response viewer |
| State | Zustand | Lightweight, simple persistence |
| Local storage | **IndexedDB via Dexie** | Collections, environments, history persist in the browser with no backend DB |
| Validation | Zod | Validate imported JSON (environments, collections) |
| Request proxy | **Next.js Route Handler** (`/api/proxy`) on Vercel | Browsers block most cross-origin API calls (CORS) and hide some response headers; the proxy makes the real request server-side and returns status, headers, body, timing and size |
| Testing | Vitest + Playwright (smoke) | |

**Proxy requirements:** forward method/URL/headers/body; return full response headers, status, timing and size; enforce a request timeout and a max body size; block requests to private/internal IP ranges and localhost (SSRF protection); never log secrets. Offer an option to send directly from the browser (no proxy) for CORS-friendly APIs.

## Core features (MVP)

### Collections & requests
- Create, rename, duplicate, delete **collections**, nested **folders**, and **requests**.
- Sidebar tree with drag-and-drop reordering, search/filter.
- Multiple open requests in **tabs**; unsaved-changes indicator.
- Import/export collections as JSON (own format; Postman v2.1 import is a strong nice-to-have).

### Request builder
- Method selector (GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS) and URL bar.
- **Params** tab — key/value table synced two-way with the URL query string; enable/disable per row.
- **Path variables** — `:id` style segments get their own table.
- **Headers** tab — key/value table with enable/disable, autocomplete for common headers.
- **Authorization** tab — No Auth, Bearer Token, Basic Auth, API Key (header or query), OAuth 2.0 Client Credentials, and an **Adobe IMS (OAuth Server-to-Server)** preset that fetches and caches an access token. Auth can be inherited from the parent folder/collection.
- **Body** tab — none, raw (JSON / text / XML), form-data, x-www-form-urlencoded, binary/file.
- `{{variable}}` interpolation everywhere (URL, params, headers, auth, body), with highlighting and hover showing the resolved value; unresolved variables flagged.

### Response viewer
- Status code (colour-coded), time, size.
- **Body** — pretty (formatted, collapsible JSON), raw, and preview views; search within body; copy/download.
- **Response headers** table.
- **Request headers actually sent** (after variable resolution and auth injection) — shown in a separate tab so the user sees exactly what went over the wire.

### Environments & variables
- Create multiple environments; switch active environment from the top bar.
- Add/edit variables **manually** in a table (with a "secret" flag that masks the value).
- **Import variables from JSON** — accept both a simple `{ "key": "value" }` object and the Postman environment export format; validate and show errors clearly. Export environments to JSON (with an option to strip secrets).
- Collection-level variables and global variables, with a clear precedence order (document it).

### Copy as cURL
- One-click **copy cURL** of the current request with variables resolved (option to keep `{{placeholders}}` or mask secrets).
- Nice-to-have: import a request by pasting a cURL command.

### History
- Automatic history of sent requests (method, URL, status, time); click to reopen.

## Pre-loaded AEP collections

Source: <https://developer.adobe.com/experience-platform-apis/> and the OpenAPI specs it links to.

- Build a **script** (e.g. `scripts/import-aep-specs.ts`) that converts Adobe's OpenAPI specs into the tool's collection format, so the collections can be regenerated when Adobe updates them. Commit the generated JSON so the app works offline.
- One collection per AEP API area (e.g. Catalog Service, Schema Registry, Identity Service, Query Service, Flow Service, Segmentation, Real-Time Customer Profile, Batch/Streaming Ingestion, Sandbox Management, Privacy Service, Destinations, Observability, etc. — use whatever areas the docs actually publish), with folders per resource and example bodies where the spec provides them.
- Ship an **"AEP" environment template** with the standard variables, e.g.:
  - `PLATFORM_GATEWAY` (e.g. `https://platform.adobe.io`)
  - `CLIENT_ID` / `API_KEY`, `CLIENT_SECRET` (secret), `IMS_ORG`, `SANDBOX_NAME`, `SCOPES`, `ACCESS_TOKEN` (secret)
- Pre-configure collection-level auth/headers so every AEP request sends `Authorization: Bearer {{ACCESS_TOKEN}}`, `x-api-key`, `x-gw-ims-org-id`, and `x-sandbox-name`.
- Provide a **"Get access token"** request / auth preset against Adobe IMS that stores the token back into `ACCESS_TOKEN` automatically.
- Pre-loaded collections are read-only templates; users can **fork** them into editable copies.

## UX & quality bar
- Three-pane layout: sidebar (collections / environments / history) · request builder · response viewer (resizable, can stack vertically on narrow screens).
- Light / dark / system theme.
- Keyboard shortcuts: `Ctrl/Cmd+Enter` send, `Ctrl/Cmd+S` save, `Ctrl/Cmd+K` command palette, `Ctrl/Cmd+T` new tab.
- Empty states, loading states, toasts for errors; friendly messages for network/CORS/timeout failures.
- Accessible (keyboard navigation, focus states, sufficient contrast).
- Responsive down to tablet width; usable (read-only acceptable) on mobile.
- TypeScript strict mode, ESLint + Prettier, no `any` without reason.

## Security notes
- Secrets live only in the user's browser storage by default; say so clearly in the UI and README.
- The proxy must not store or log request bodies, headers, or tokens.
- SSRF protection and rate limiting on the proxy.
- Consider whether the deployed app needs access protection (see open questions).

## Open questions to raise with me before building
Ask these (and any others you identify) and wait for answers:
1. Final **name** from your shortlist.
2. **Persistence:** browser-only (IndexedDB) for v1, or do I need accounts + cloud sync (e.g. Vercel Postgres / Supabase) so collections follow me across devices?
3. **Access:** should the Vercel deployment be public, or protected (password, Vercel Auth, SSO)? An open proxy on the public internet can be abused.
4. **AEP coverage:** all published AEP APIs, or a priority subset to start with?
5. **AEP auth:** OAuth Server-to-Server only, or also legacy JWT (deprecated by Adobe) / manual token paste?
6. Is **Postman import/export** compatibility required for v1?
7. Any **branding** preferences (colours, logo style)?
8. Single user or **team sharing** of collections/environments?

## Feature ideas to propose after MVP
Present these with effort/value estimates and let me choose:
- Pre-request and test **scripts** (sandboxed JS) with assertions and a test results tab.
- **Collection runner** (run a folder/collection in sequence, with data file iteration).
- Code snippet generation beyond cURL (fetch, axios, Python requests, Node, Java).
- Paste-cURL to create a request; Postman/Insomnia/OpenAPI import.
- Response diff between two runs; save example responses.
- Chained requests: extract values from a response into variables (JSONPath).
- GraphQL support; WebSocket / Server-Sent Events.
- Auto-generated docs view for a collection.
- AEP-specific helpers: sandbox switcher in the top bar, token expiry countdown with auto-refresh, Query Service SQL editor, schema/XDM browser.
- Cloud sync, workspaces, and sharing links.
- PWA / offline support.

## Deliverables
1. Working Next.js app deployable to Vercel (include `vercel.json` only if needed).
2. Generated AEP collections + AEP environment template + the regeneration script.
3. Favicon/logo assets and web manifest.
4. `docs/DECISIONS.md` — design decision log.
5. Tests: unit tests for variable resolution, cURL generation, env JSON import; a Playwright smoke test for send-request flow.
6. **`README.md`** covering: what the tool is, screenshots, features, tech stack, local setup (`npm install`, `npm run dev`), environment variables, deploying to Vercel, setting up AEP credentials (Adobe Developer Console → OAuth Server-to-Server project → fill the AEP environment), importing environments via JSON (with example), proxy & security notes, regenerating AEP collections, project structure, and roadmap.

## Suggested build order
1. Answer-gathering (open questions) → write initial `docs/DECISIONS.md`.
2. Scaffold Next.js + Tailwind + shadcn, layout shell, theming, name & favicon.
3. Data model + IndexedDB persistence (collections, requests, environments, history).
4. Request builder (params, headers, auth, body) + variable interpolation.
5. `/api/proxy` route + response viewer (body, response headers, sent request headers, timing).
6. Environments UI + JSON import/export.
7. Copy as cURL.
8. AEP OpenAPI import script + pre-loaded collections + AEP environment + IMS token flow.
9. Polish (shortcuts, empty states, error handling, responsiveness), tests.
10. Feature proposals → README → ask approval → git init, commit, push to the repo.
