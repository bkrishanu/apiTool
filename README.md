<p align="center">
  <img src="src/app/icon.svg" width="72" height="72" alt="Ferry logo" />
</p>

<h1 align="center">Ferry</h1>

<p align="center">
  A modern, web-based API client — build requests, organise collections, switch environments and see every header that goes over the wire.<br/>
  Ships with the <strong>Adobe Experience Platform (AEP)</strong> APIs pre-loaded. Deploys to <strong>Vercel</strong>.
</p>

![Ferry — sending an AEP Catalog request](docs/screenshots/ferry-light.png)

| Exact request that was sent | Environments | Dark mode |
|---|---|---|
| ![Sent request](docs/screenshots/ferry-sent-request.png) | ![Environment editor](docs/screenshots/ferry-environment.png) | ![Dark mode](docs/screenshots/ferry-dark.png) |

---

## Contents

- [Features](#features)
- [Tech stack](#tech-stack)
- [Quick start (local)](#quick-start-local)
- [Configuration (environment variables)](#configuration-environment-variables)
- [Deploying to Vercel](#deploying-to-vercel)
- [Using Ferry with Adobe Experience Platform](#using-ferry-with-adobe-experience-platform)
- [Environments and variables](#environments-and-variables)
- [The proxy and security](#the-proxy-and-security)
- [Regenerating the AEP collections](#regenerating-the-aep-collections)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Testing](#testing)
- [Project structure](#project-structure)
- [Roadmap](#roadmap)

## Features

**Requests**
- Methods: GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS. The URL bar highlights `{{variables}}`.
- **Params** table synced two ways with the query string, plus **path variables** from `:name` segments.
- **Headers** table with autocomplete, bulk edit, and collection-level headers (shown as inherited).
- **Authorization**:
  - No auth, Bearer token, Basic, API key (header or query), and OAuth 2.0 client credentials.
  - **Adobe IMS (OAuth Server-to-Server)**, with automatic token fetch and refresh.
  - Auth is inherited from the folder or collection, and the UI shows where it comes from.
- **Body**: none, raw (JSON / text / XML / HTML / JS, with a JSON *Beautify* button), form-data (text and files), x-www-form-urlencoded, and binary.
- **Capture**: copy a value from a response (JSON path, header, or status) into a variable. Use it to chain requests, for example to store an access token or a new resource id.
- **Copy as cURL**, three ways: values resolved, secrets kept as `{{vars}}`, or all `{{vars}}`. **Import from cURL** with a dialog, or paste a command straight into the URL bar.
- **Code snippets** for cURL, JavaScript `fetch`, Node.js `axios`, Python `requests`, Java `HttpClient`, Go `net/http` and PowerShell.

**Responses**
- Status (colour-coded), time and size.
- Pretty (formatted, foldable JSON with search), raw, and preview (HTML in a sandboxed frame, images, PDF).
- **Response headers**, plus a **Request** tab with the exact URL, headers and body that were sent.
- Copy or download the body.

**Organisation**
- Collections → nested folders → requests. Create, rename, duplicate, delete, **drag & drop**, search, and context menus.
- Multiple tabs with unsaved-changes dots and preview tabs, plus a command palette (`Ctrl/⌘+K`) that searches every request.
- History of every request sent, grouped by day. Click an entry to reopen it.
- **Collection runner**: run a collection or folder in order, for N iterations or once per row of a **CSV / JSON data file**.
  - Row columns become `{{variables}}`.
  - Optional delay and stop-on-failure.
  - Shows pass/fail per request with an expandable response, and exports results as JSON.
- **Environments** you switch from the top bar, plus collection variables and globals. Variables can be marked **secret**.
- **Import**: **OpenAPI 3 / Swagger 2 specs** (JSON or YAML, from a file, by pasting, or by URL; becomes a collection with a `{{baseUrl}}` variable and auth), Postman collections (v2.0/v2.1), Postman environments, Ferry exports, and environment JSON (flat object or `[{key, value}]`). **Export** collections, environments, or a full workspace backup.

**AEP**
- **29 collections / 596 requests**, generated from Adobe's official OpenAPI specs, covering every API on the AEP reference site.
- An **AEP environment template** with every required variable, and a **Getting Started** collection with token and connection checks.
- Every AEP request sends `Authorization`, `x-api-key`, `x-gw-ims-org-id` and `x-sandbox-name` automatically.
- **One environment per Developer Console project.** A token is saved to `{{ACCESS_TOKEN}}` in the environment that was active when the request was sent, and each environment keeps its own token. Create more with **New AEP environment (from template)**.
- **Top-bar AEP helpers** (shown when the active environment is an AEP one):
  - **Sandbox switcher**: lists your sandboxes and sets `{{SANDBOX_NAME}}`.
  - **Token indicator**: shows time left, with *Get new token*.
- **Tools menu**:
  - **Query Service editor**: run batch queries and track their state, or run accelerated-store queries and see rows.
  - **XDM schema browser**: tenant and global schemas, with a field tree and copy-path.

**Look & feel**
- Clean, dense, professional UI with light / dark / system themes and a teal accent.
- Resizable panes, keyboard-first, and accessible (Radix primitives, focus states, ARIA labels).
- Responsive: on phones the sidebar becomes a drawer and the panes stack.

## Tech stack

| Concern | Choice |
|---|---|
| Framework | Next.js 16 (App Router, Turbopack) + React 19 + TypeScript (strict) |
| UI | Tailwind CSS v4, shadcn/ui (Radix), lucide-react, sonner, next-themes |
| Editors | CodeMirror 6 (`@uiw/react-codemirror`) |
| State / storage | Zustand + IndexedDB (`idb-keyval`), debounced persistence |
| Validation | Zod |
| Proxy | Next.js route handler + undici (custom DNS guard) |
| Tests | Vitest (unit) and Playwright (end-to-end) |

The reasoning behind each choice is in [docs/DECISIONS.md](docs/DECISIONS.md).

## Quick start (local)

Requirements: **Node.js 20.9+** (developed on Node 24) and npm.

```bash
npm install
npm run dev          # http://localhost:3000
```

Other scripts:

| Script | What it does |
|---|---|
| `npm run build` / `npm start` | Production build / serve |
| `npm run lint` · `npm run typecheck` | ESLint · TypeScript |
| `npm test` | Unit tests (Vitest) |
| `npm run test:e2e` | End-to-end tests (Playwright). Run `npx playwright install chromium` once first |
| `npm run aep:import` | Regenerate the AEP collections from Adobe's specs |
| `npm run icons` | Regenerate favicon / app icons from `src/app/icon.svg` |
| `npm run format` | Prettier |

> Want to call APIs on `localhost` from your local Ferry? Set `FERRY_ALLOW_PRIVATE_NETWORKS=true` in `.env.local` (development only — see [security](#the-proxy-and-security)).

## Configuration (environment variables)

Copy `.env.example` to `.env.local` for local development, or set the variables in Vercel.

| Variable | Default | Purpose |
|---|---|---|
| `FERRY_PASSWORD` | *(unset — open)* | Enables the password gate on every page and API route. **Set this for any public deployment.** |
| `FERRY_SESSION_SECRET` | `FERRY_PASSWORD` | Optional key for signing the session cookie. Changing it signs everyone out. |
| `FERRY_RATE_LIMIT_PER_MINUTE` | `120` | Proxy requests per minute per client IP (per server instance). |
| `FERRY_MAX_RESPONSE_BYTES` | `3145728` | Largest response body the proxy returns. Larger bodies are truncated and flagged. |
| `FERRY_ALLOW_PRIVATE_NETWORKS` | `false` | **Local development only.** Lets the proxy reach localhost and private IPs. |

## Deploying to Vercel

1. Push this repository to GitHub (`https://github.com/bkrishanu/apiTool`).
2. In Vercel, choose **Add New → Project** and import the repository. The framework is detected as **Next.js**; keep the default build settings. No `vercel.json` is needed.
3. Under **Settings → Environment Variables**, add **`FERRY_PASSWORD`** (and optionally the other variables above) for Production and Preview.
4. Deploy. Open the URL, sign in with the password, and you're in.

Notes:
- The proxy route sets `maxDuration = 60` seconds. The in-app timeout is capped at 120 s, but requests that run past the function's limit are cut off by Vercel.
- Vercel limits function payloads to ~4.5 MB, so the proxy caps request bodies at 4 MB and responses at 3 MB (configurable).
- For extra protection, add a Vercel Firewall rate-limit rule on `/api/proxy`.

## Using Ferry with Adobe Experience Platform

### 1. Create a credential in Adobe Developer Console
1. Go to <https://developer.adobe.com/console> → **Create new project** → **Add API** → **Experience Platform API**.
2. Choose **OAuth Server-to-Server**, select the product profiles you need, and save.
3. From the credential page, copy the **Client ID**, **Client Secret**, **Organization ID** and **Scopes**.

### 2. Fill in the AEP environment
On first launch Ferry creates and activates an **AEP** environment. Open it (the 👁 button next to the environment switcher) and set:

| Variable | Value |
|---|---|
| `CLIENT_ID` | Client ID (also sent as `x-api-key`) |
| `CLIENT_SECRET` | Client secret *(secret)* |
| `IMS_ORG` | Organization ID, e.g. `ABC123@AdobeOrg` |
| `SANDBOX_NAME` | e.g. `prod` (all lowercase) |
| `SCOPES` | Pre-filled with the AEP default (`openid,AdobeID,read_organizations,additional_info.projectedProductContext,session`). Replace it if your credential lists different scopes |
| `ACCESS_TOKEN` | Filled automatically |

Gateways (`PLATFORM_GATEWAY`, `REACTOR_GATEWAY`, `DCS_GATEWAY`, `EXPERIENCE_GATEWAY`, `IMS_HOST`) are pre-filled.

You can also **import the values from JSON**: open the environment and click *Import JSON*, or use **New → Import…**. For example:

```json
{
  "CLIENT_ID": "1a2b3c4d5e6f…",
  "CLIENT_SECRET": "p8e-…",
  "IMS_ORG": "ABC123@AdobeOrg",
  "SANDBOX_NAME": "prod"
}
```

Variables named like `*SECRET*`, `*TOKEN*` or `*PASSWORD*` are marked secret automatically. Postman environment exports and Ferry environment exports work too. A ready-made template is at [`public/aep/aep-environment.json`](public/aep/aep-environment.json).

### Several projects or orgs?
Create one environment per Developer Console project: **Active environment → New AEP environment (from template)**, or **Tools → New AEP environment**. Each environment has its own `CLIENT_ID` / `CLIENT_SECRET` / `IMS_ORG` / `SANDBOX_NAME`.

When a token is generated, either automatically on send or with *Get access token* / *Get new token*, it is saved to `{{ACCESS_TOKEN}}` in **the environment that was active when the request started**, even if you switch environments while it is in flight. Switching back reuses that project's cached token until it nears expiry.

### 3. Send requests
- Run **AEP – Getting Started → Get access token** to check your credentials. The token is captured into `{{ACCESS_TOKEN}}`.
- In practice you don't have to: every AEP collection uses **Adobe IMS** auth, so the first request fetches a token automatically and later requests reuse it until shortly before it expires.
- Run **List sandboxes (connection check)** to confirm org and permission access.
- Browse the **AEP API library** in the sidebar, or press `Ctrl/⌘+K` and type an operation name.
- Use the **sandbox switcher** in the top bar to change `{{SANDBOX_NAME}}`.
- **Tools → Query Service editor**:
  - *Batch query* submits SQL to `POST /queries` and tracks it until it finishes (state, duration, row count, errors). Adobe's REST API doesn't return SELECT rows, so write results with `CREATE TABLE AS SELECT` / `INSERT INTO`, or use a PostgreSQL client.
  - *Accelerated store* (`POST /accelerated-queries`) returns rows directly, but only for accelerated-store databases.
- **Tools → XDM schema browser** lists tenant and global schemas and shows each one's full field tree. *Open as request* turns the call into a tab.

AEP templates are **read-only**. Edit freely and use **Save copy…** to keep your version, or **Fork collection** from a collection's menu to get an editable copy of the whole thing.

> **Already have a token?** Paste it into `ACCESS_TOKEN` and turn off *Fetch token automatically* in the collection's Authorization settings (fork the collection first), or set the request's auth to *Bearer token* with `{{ACCESS_TOKEN}}`.

## Environments and variables

- Use `{{NAME}}` anywhere: URL, params, path variables, headers, auth fields and bodies. Typing `{{` opens autocomplete, and hovering a variable shows its value and scope.
- **Precedence:** active environment → collection variables → globals.
- **Dynamic variables:** `{{$guid}}`, `{{$randomUUID}}`, `{{$timestamp}}`, `{{$isoTimestamp}}`, `{{$randomInt}}`.
- **Secrets** are masked on screen, can be left out of exports, and can stay as `{{NAME}}` in copied cURL commands.
- **Import formats** (auto-detected):
  - flat object `{"KEY": "value"}`
  - array `[{"key": "KEY", "value": "value", "secret": true}]`
  - Postman environment `{"name", "values": [...]}`
  - Ferry environment export

## The proxy and security

Browsers block most cross-origin API calls, including AEP's, and hide many response headers. Ferry therefore sends requests through its own server route, **`/api/proxy`**, by default. You can switch to *direct* (browser) mode in Settings for CORS-enabled APIs.

What the proxy does and doesn't do:
- **No storage, no logging.** Request headers, bodies and tokens are not written anywhere, and error messages never echo them.
- **Exact headers.** It sends exactly the headers you configured, plus `Host`, `Content-Length` and documented defaults for `User-Agent`, `Accept` and `Accept-Encoding` when you haven't set them. The *Request* tab shows all of them.
- **SSRF protection:**
  - Only `http(s)` URLs are allowed.
  - Private, loopback, link-local (including the `169.254.169.254` metadata endpoint), CGNAT and reserved addresses are refused.
  - Every DNS answer is checked at connect time, which also blocks DNS rebinding.
- **Redirects** are followed (up to 10). Each hop is re-checked, and credentials are dropped when the origin changes.
- **Limits:** request timeout (default 30 s, max 120 s), 4 MB request bodies, 3 MB responses, and a per-IP rate limit.

Your data stays in **your browser's IndexedDB**: collections, environments (including secrets), history and cached tokens. Nothing is stored server-side. Use **Settings → Back up** to export it.

## Regenerating the AEP collections

```bash
npm run aep:import            # uses cached specs in scripts/.aep-specs (downloads missing ones)
npm run aep:import -- --fresh # re-download every spec first
```

- **Source:** the OpenAPI files behind <https://developer.adobe.com/experience-platform-apis/>, from the [AdobeDocs/experience-platform-apis](https://github.com/AdobeDocs/experience-platform-apis) repository (`static/swagger-specs`).
- **Converter:** [`src/lib/openapi/convert.ts`](src/lib/openapi/convert.ts), which handles OpenAPI 3 and Swagger 2.0.
- **Output:** `public/aep/*.json` plus `public/aep/index.json`. Commit the regenerated files.
- **Request ids are stable** across runs, so tabs and history keep working after an update. To add an API Adobe publishes later, add its slug to `SPECS` in [`scripts/import-aep-specs.ts`](scripts/import-aep-specs.ts).

## Keyboard shortcuts

| Keys | Action |
|---|---|
| `Ctrl/⌘ + Enter` | Send request |
| `Ctrl/⌘ + S` | Save (or *Save as…*) |
| `Ctrl/⌘ + K` | Command palette |
| `Alt + T` / `Alt + W` | New tab / close tab (browsers reserve `Ctrl+T/W`) |
| `Ctrl/⌘ + Alt + ← / →` | Previous / next tab |
| `Ctrl/⌘ + B` | Toggle sidebar |
| `Ctrl/⌘ + E` | Switch environment |
| `Ctrl/⌘ + Shift + C` | Copy as cURL |
| `Ctrl/⌘ + F` | Search inside the response body / request body |
| `?` | Show shortcuts |

## Testing

```bash
npm test                          # 67 unit tests
npx playwright install chromium   # once
npm run test:e2e                  # 15 end-to-end tests (starts `next dev` on port 3211)

# the same suite against a deployment (signs in first; the password is read from the environment only)
FERRY_E2E_URL=https://your-app.vercel.app FERRY_E2E_PASSWORD=… npm run test:e2e:live
```

The end-to-end tests mock `/api/proxy`, so they need neither network access nor Adobe credentials. They cover:
- the full AEP flow: automatic IMS token, then `Authorization`, `x-api-key`, `x-gw-ims-org-id` and `x-sandbox-name` on the API call;
- **per-environment tokens** across two projects;
- the sandbox switcher, Query Service, schema browser, code snippets, OpenAPI import, and the runner with a CSV data file.

## Project structure

```
src/
  app/
    api/proxy/route.ts        server-side request proxy (SSRF guard, limits, exact headers)
    api/auth/*                password-gate login / logout / status
    login/                    sign-in page
    icon.svg, favicon.ico, apple-icon.png, manifest.ts
  proxy.ts                    password gate (Next.js 16 "proxy", formerly middleware)
  components/
    workspace/                shell, top bar, tabs, command palette
    aep/                      sandbox switcher, token indicator, Query Service, schema browser
    runner/                   collection runner
    sidebar/                  collections tree (drag & drop), AEP library, environments, history
    request/                  URL bar, params/headers tables, auth, body, captures
    response/                 response viewer
    dialogs/                  save-as, import, environment, collection, folder, settings…
    common/                   variable-aware input, code editor, key/value table, markdown
    ui/                       shadcn/ui primitives
  lib/
    types.ts                  data model
    variables.ts url.ts       interpolation, params/path sync, encoding
    prepare.ts                auth inheritance + final request assembly
    execute.ts transport.ts   send flow, tokens, captures, history
    curl.ts importers.ts      cURL import/export, Postman / env / workspace import
    snippets.ts csv.ts        code generators, runner data files
    aep-client.ts             AEP helper calls (uses the active environment's credentials)
    openapi/convert.ts        OpenAPI → collection converter (AEP generator + user imports)
    openapi/import.ts         OpenAPI detection (JSON/YAML) + {{baseUrl}} / auth mapping
    server/                   network guard, rate limit, session signing
  store/                      Zustand stores (persisted workspace, runtime state)
public/aep/                   generated AEP collections + environment template
scripts/                      AEP generator, icon generator, Vitest launcher
tests/unit, tests/e2e         Vitest and Playwright suites
docs/DECISIONS.md             design decision log
```

## Roadmap

Ideas for future releases. See [docs/DECISIONS.md](docs/DECISIONS.md) for what's in and out of scope today.

- Pre-request and test scripts (sandboxed JS) with assertions and a test-results tab. The runner already reports pass/fail by status code.
- Query Service results for SELECT through the PostgreSQL interface (server-side `pg` connection).
- Response diff between runs, and saved example responses.
- GraphQL mode; WebSocket / Server-Sent Events.
- Optional cloud sync, workspaces and share links.
- PWA / offline install.
