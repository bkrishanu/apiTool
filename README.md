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
- [Personal accounts and sync across devices](#personal-accounts-and-sync-across-devices)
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
- **Headers** table with autocomplete and bulk edit. **Inherited collection headers are editable per request**: change a value or untick a header for that request only (the collection keeps its value), and reset with one click.
- Params, headers and variable tables have **resizable columns** (drag a column edge; double-click to reset). Widths are remembered.
- **Generate values**: every param, header, form field and variable row has a ✨ *Generate* menu for that row, and the JSON body has a *Generate* button where you pick the attribute (the one under the cursor is preselected). Choose:
  - a **date-time**: UTC as `YYYY-MM-DDTHH:MM:SSZ`, or, after picking a **Time zone** in the same menu, that zone's time with its offset (`2026-12-05T20:00:00+05:30`). The zone is remembered;
  - **epoch** in seconds or milliseconds, or a **UUID**;
  - either a **fixed value** made now, or a `{{$variable}}` that makes a **new value on every send**.
- **Authorization**:
  - No auth, Bearer token, Basic, API key (header or query), and OAuth 2.0 client credentials.
  - **Adobe IMS (OAuth Server-to-Server)**, with automatic token fetch and refresh.
  - Auth is inherited from the folder or collection, and the UI shows where it comes from.
- **Body**: none, raw (JSON / text / XML / HTML / JS, with a JSON *Beautify* button), form-data (text and files), x-www-form-urlencoded, and binary.
- **Capture**: copy a value from a response (JSON path, header, or status) into a variable. Use it to chain requests, for example to store an access token or a new resource id.
- **Copy as cURL**, three ways: values resolved, secrets kept as `{{vars}}`, or all `{{vars}}`. **Import from cURL** on the Import dialog's *cURL command* tab (a command pasted on its first tab switches there automatically). Give it a name and, optionally, save it straight into a collection or folder. Long commands scroll inside the dialog. You can also paste a command straight into the URL bar.
- **One Import, one New environment.** *New → Import…* (also in `Ctrl/⌘+K`) takes files, URLs, pasted JSON, OpenAPI, Postman, environments, workspace backups and cURL. *New environment…* (in the *New* menu, the environment switcher, the sidebar's **+** and `Ctrl/⌘+K`) opens one dialog: **Blank**, **AEP template** or **Import**.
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
- **Environment colours**: give an environment a colour (e.g. red for production). While it's active, a strip in that colour runs across the top of the window and the environment switcher is tinted, so you always know where requests go.
- **Variables are coloured by scope** wherever they appear: environment (blue), collection (orange), global (green), dynamic (purple), not set (red). Hovering a variable shows its value and scope.
- **Import**: **OpenAPI 3 / Swagger 2 specs** (JSON or YAML, from a file, by pasting, or by URL; becomes a collection with a `{{baseUrl}}` variable and auth), Postman collections (v2.0/v2.1), Postman environments, Ferry exports, and environment JSON (flat object or `[{key, value}]`). **Export** collections, environments, or a full workspace backup.

**AEP**
- **30 collections / 605 requests**: 28 generated from Adobe's official OpenAPI specs (every API on the AEP reference site), plus **Getting Started** and a hand-written **Data Landing Zone (DLZ)** collection (DLZ source and destination, from Adobe's Experience League tutorials).
- An **AEP environment template** with every required variable, and a **Getting Started** collection with token and connection checks.
- Every AEP request sends `Authorization`, `x-api-key`, `x-gw-ims-org-id` and `x-sandbox-name` automatically.
- **One environment per Developer Console project.** A token is saved to `{{ACCESS_TOKEN}}` in the environment that was active when the request was sent, and each environment keeps its own token. Create more with **New AEP environment (from template)**.
- **Token timer** in the top bar: time left on the active environment's access token, with *Get new token*. It starts as soon as a token arrives, whether from Adobe IMS / OAuth 2.0 auth or from any request whose response contains `access_token` and `expires_in` (for example *Get access token*, or a Salesforce Marketing Cloud `/v2/token` call), so it works for non-AEP APIs too.

**Accounts & sync**
- **Personal accounts**: each person signs up with a username and password (needs your invite code). Their collections, environments, history and settings are saved to their account and **follow them to any device** they sign in on.
- **Privacy:** workspaces are encrypted on the server (AES-256-GCM), and users never see each other's data.
- **Saving:** changes save automatically a moment after you make them. Other devices pick them up when you return to the tab. A dialog asks which copy to keep if two devices edited at once.
- **Recovery:** a recovery code at sign-up lets you reset a forgotten password. **Change password** and **Delete account** are in the account menu.

**Look & feel**
- Clean, dense, professional UI with light / dark / system themes and a teal accent.
- Resizable panes, keyboard-first, and accessible (Radix primitives, focus states, ARIA labels).
- The sidebar **collapses to an icon rail** (its collapse button, `Ctrl/⌘+B`, or drag it narrow) instead of disappearing. Click a rail icon to reopen it on that section. When it is narrow, inactive section tabs show only their icon, so none is pushed out of view.
- Responsive: on phones the sidebar becomes a drawer and the panes stack.

## Tech stack

| Concern | Choice |
|---|---|
| Framework | Next.js 16 (App Router, Turbopack) + React 19 + TypeScript (strict) |
| UI | Tailwind CSS v4, shadcn/ui (Radix), lucide-react, sonner, next-themes |
| Editors | CodeMirror 6 (`@uiw/react-codemirror`) |
| State / storage | Zustand + IndexedDB (`idb-keyval`), debounced persistence; per-user sync to Neon Postgres |
| Accounts | scrypt password hashes, HMAC-signed session cookies, AES-256-GCM workspace encryption (Node `crypto`) |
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

Ferry runs in one of three modes, chosen automatically:

| Mode | When | Sign-in | Where data lives |
|---|---|---|---|
| **Personal accounts** | A database is configured (`DATABASE_URL`) | Each person's own username + password | Their account (encrypted on the server), plus a copy in each browser |
| **Shared password** | No database, `FERRY_PASSWORD` set | One password for everyone | Each person's browser only |
| **Open** | Neither | None | Each person's browser only (local development) |

| Variable | Default | Purpose |
|---|---|---|
| `DATABASE_URL` | *(unset)* | Neon Postgres connection string. Setting it turns on **personal accounts**. Vercel adds it when you connect Neon. `POSTGRES_URL` also works. |
| `FERRY_ENCRYPTION_KEY` | *(required with accounts)* | Key used to encrypt every workspace at rest. **Keep it safe:** changing or losing it makes saved workspaces unreadable. |
| `FERRY_INVITE_CODE` | *(unset — sign-up off)* | The code people must enter to create an account. Share it only with people you want on your deployment. |
| `FERRY_SESSION_SECRET` | `FERRY_ENCRYPTION_KEY` / `FERRY_PASSWORD` | Optional key for signing session cookies. Changing it signs everyone out. |
| `FERRY_SIGNUP_RATE_LIMIT` / `FERRY_LOGIN_RATE_LIMIT` | `5` / `10` | Sign-ups per 10 minutes / sign-in attempts per minute, per client IP. |
| `FERRY_PASSWORD` | *(unset — open)* | Shared-password mode only (ignored when accounts are on). |
| `FERRY_RATE_LIMIT_PER_MINUTE` | `120` | Proxy requests per minute per client IP (per server instance). |
| `FERRY_MAX_RESPONSE_BYTES` | `3145728` | Largest response body the proxy returns. Larger bodies are truncated and flagged. |
| `FERRY_ALLOW_PRIVATE_NETWORKS` | `false` | **Local development only.** Lets the proxy reach localhost and private IPs. |

## Deploying to Vercel

1. Push this repository to GitHub (`https://github.com/bkrishanu/apiTool`).
2. In Vercel, choose **Add New → Project** and import the repository. The framework is detected as **Next.js**; keep the default build settings. No `vercel.json` is needed.
3. Choose how people sign in:
   - **Personal accounts (recommended):** follow [the steps below](#personal-accounts-and-sync-across-devices).
   - **Shared password:** under **Settings → Environment Variables**, add **`FERRY_PASSWORD`**.
4. Deploy. Open the URL and sign in.

Notes:
- The proxy route sets `maxDuration = 60` seconds. The in-app timeout is capped at 120 s, but requests that run past the function's limit are cut off by Vercel.
- Vercel limits function payloads to ~4.5 MB, so the proxy caps request bodies at 4 MB and responses at 3 MB (configurable).
- For extra protection, add a Vercel Firewall rate-limit rule on `/api/proxy`.

## Personal accounts and sync across devices

With accounts on, User 1 signs up once, works on laptop 1, then signs in on laptop 2 and finds the same collections, environments and settings. User 2 has a separate account and never sees User 1's data.

### Set up (once, in Vercel; free)
1. **Add a database:** open your Vercel project → **Storage** → **Create Database / Connect** → **Neon** (Postgres, free plan) → connect it to the project for all environments. Vercel adds `DATABASE_URL` for you. Ferry creates its two tables, users and workspaces, on first use.
2. **Add the encryption key:** **Settings → Environment Variables** → `FERRY_ENCRYPTION_KEY` = a random value, e.g. from
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
   Store a copy somewhere safe. Without it, saved workspaces can't be decrypted.
3. **Add an invite code:** `FERRY_INVITE_CODE` = any phrase you'll give to the people you invite.
4. **Remove `FERRY_PASSWORD`** (optional). It's ignored once accounts are on.
5. **Redeploy:** Deployments → ⋯ → Redeploy.

### Using it
- **Sign up:** open the URL → **Create an account** → username, password, invite code. **Save the recovery code** shown next; it's the only way to reset a forgotten password.
- **Your browser's existing work:** on the first sign-in, Ferry offers to move what's already in that browser into your account.
- **Saving:** automatic. The account menu (your initial, top right) shows *All changes saved*, *Saving…* or *Offline*. While offline you keep working, and changes upload when you're back online.
- **Another laptop:** sign in there and everything is waiting. Changes made elsewhere appear when you return to the tab, or within a minute.
- **Edited on two devices at once:** Ferry asks which copy to keep instead of silently overwriting.
- **Account menu:** **Save now**, **Change password** (signs out your other devices), **Sign out** (removes this browser's copy; it's safe on the server), and **Delete account**.
- **Forgot password:** use **Forgot password?** on the sign-in page with your username and recovery code. You'll get a new recovery code.

What is synced: collections, environments (including secrets), globals, open tabs, the last 50 history entries, cached tokens and settings. What stays per device: sidebar layout, expanded folders and panel sizes.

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
Create one environment per Developer Console project: **New environment… → AEP template** (from the environment switcher, the *New* menu or the sidebar's **+**). Each environment has its own `CLIENT_ID` / `CLIENT_SECRET` / `IMS_ORG` / `SANDBOX_NAME`.

When a token is generated, either automatically on send or with *Get access token* / *Get new token*, it is saved to `{{ACCESS_TOKEN}}` in **the environment that was active when the request started**, even if you switch environments while it is in flight. Switching back reuses that project's cached token until it nears expiry.

### 3. Send requests
- Run **AEP – Getting Started → Get access token** to check your credentials. The token is captured into `{{ACCESS_TOKEN}}`.
- In practice you don't have to: every AEP collection uses **Adobe IMS** auth, so the first request fetches a token automatically and later requests reuse it until shortly before it expires.
- Run **List sandboxes (connection check)** to confirm org and permission access.
- Browse the **AEP API library** in the sidebar, or press `Ctrl/⌘+K` and type an operation name.
- To use another sandbox, change `{{SANDBOX_NAME}}` in the environment, or override the inherited `x-sandbox-name` header on a single request (Headers tab).

The AEP library is **yours to edit**: change params, headers, bodies, auth, folders or collection settings and press **Save**. Changes are stored in your account (and follow you to other machines); every new account starts from the default library. An edited collection is marked *edited* in the sidebar, and **Reset to default** in its ⋯ menu discards your changes. **Duplicate** copies a collection into *My collections*.

> **Already have a token?** Paste it into `ACCESS_TOKEN` and turn off *Fetch token automatically* in the collection's Authorization settings, or set the request's auth to *Bearer token* with `{{ACCESS_TOKEN}}`.

## Environments and variables

- Use `{{NAME}}` anywhere: URL, params, path variables, headers, auth fields and bodies. Typing `{{` opens autocomplete, and hovering a variable shows its value and scope.
- **Precedence:** active environment → collection variables → globals.
- **Colours** show where each variable comes from: environment (blue), collection (orange), global (green). The variable dialogs carry the same colour.
- **Dynamic variables** (a new value on every send): `{{$utcTimestamp}}` (`YYYY-MM-DDTHH:MM:SSZ`), `{{$datetime:Asia/Kolkata}}` (that zone's time with its offset, for any IANA zone), `{{$isoTimestamp}}` (with milliseconds), `{{$timestamp}}` / `{{$epoch}}` (epoch seconds), `{{$epochMs}}`, `{{$guid}}` / `{{$randomUUID}}`, `{{$randomInt}}`, and `{{$counter}}` (1, 2, 3… one up per send, the same number everywhere in one request; `{{$counter:name}}` keeps a separate count; e.g. `"firstName": "Sample {{$counter}}"`). The *Generate* menus insert these for you, show the counter's next value and reset it. Their time-zone list has a search box.
- **Header values:** common headers (`Accept`, `Content-Type`, `Cache-Control`, `Accept-Encoding`, `Prefer`, …) offer a list of standard values beside the value; any other value can still be typed.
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

**Where your data lives:**
- **With personal accounts:** in your account, encrypted on the server with AES-256-GCM. The key lives only in Vercel's environment, and each workspace is bound to its user. Each browser you sign in on keeps a copy.
- **Otherwise:** only in your browser's IndexedDB.

Either way, **Settings → Back up** exports it. Passwords and recovery codes are stored only as scrypt hashes, and session cookies are HMAC-signed, HttpOnly and SameSite=Lax.

## Regenerating the AEP collections

```bash
npm run aep:import            # uses cached specs in scripts/.aep-specs (downloads missing ones)
npm run aep:import -- --fresh # re-download every spec first
npm run aep:import -- --curated-only # rebuild only Getting Started and the hand-written collections (no downloads)
```

- **Source:** the OpenAPI files behind <https://developer.adobe.com/experience-platform-apis/>, from the [AdobeDocs/experience-platform-apis](https://github.com/AdobeDocs/experience-platform-apis) repository (`static/swagger-specs`).
- **Converter:** [`src/lib/openapi/convert.ts`](src/lib/openapi/convert.ts), which handles OpenAPI 3 and Swagger 2.0.
- **Output:** `public/aep/*.json` plus `public/aep/index.json`. Commit the regenerated files.
- **Request ids are stable** across runs, so tabs and history keep working after an update. To add an API Adobe publishes later, add its slug to `SPECS` in [`scripts/import-aep-specs.ts`](scripts/import-aep-specs.ts).
- **Hand-written collections** live in [`scripts/aep-curated.ts`](scripts/aep-curated.ts), for APIs Adobe documents as tutorials rather than OpenAPI specs (currently Data Landing Zone). Every request there links to the Experience League page it comes from.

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
npm test                          # 93 unit tests
npx playwright install chromium   # once
npm run test:e2e                  # 31 end-to-end tests (starts `next dev` on port 3211 in accounts mode)

# the same suite against a deployment (credentials are read from the environment only)
FERRY_E2E_URL=https://your-app.vercel.app FERRY_E2E_PASSWORD=… npm run test:e2e:live   # shared-password mode
FERRY_E2E_URL=https://your-app.vercel.app FERRY_E2E_INVITE=… npm run test:e2e:live     # accounts mode: creates throwaway test accounts
```

The end-to-end tests mock `/api/proxy`, so they need neither network access nor Adobe credentials. They cover:
- the full AEP flow: automatic IMS token, then `Authorization`, `x-api-key`, `x-gw-ims-org-id` and `x-sandbox-name` on the API call;
- **per-environment tokens** across two projects;
- environment colours, the token timer (AEP and non-AEP tokens), the Save state, editable inherited headers, generated UTC / epoch / UUID values, the long-cURL import, code snippets, OpenAPI import, and the runner with a CSV data file.

## Project structure

```
src/
  app/
    api/proxy/route.ts        server-side request proxy (SSRF guard, limits, exact headers)
    api/auth/*                sign-up / sign-in / recovery / password / account / status
    api/workspace/route.ts    per-user workspace (encrypted, revision-checked saves)
    signup/ recover/          account pages
    login/                    sign-in page
    icon.svg, favicon.ico, apple-icon.png, manifest.ts
  proxy.ts                    password gate (Next.js 16 "proxy", formerly middleware)
  components/
    workspace/                shell, top bar (environment colour, token timer), tabs, command palette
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
    server/                   network guard, rate limit, sessions, crypto, account store (Neon / file)
    sync.ts                   workspace sync engine (debounced saves, conflicts, offline)
  store/                      Zustand stores (persisted workspace, runtime state)
public/aep/                   generated AEP collections + environment template
scripts/                      AEP generator, icon generator, Vitest launcher
tests/unit, tests/e2e         Vitest and Playwright suites
docs/DECISIONS.md             design decision log
```

## Roadmap

Ideas for future releases. See [docs/DECISIONS.md](docs/DECISIONS.md) for what's in and out of scope today.

- Pre-request and test scripts (sandboxed JS) with assertions and a test-results tab. The runner already reports pass/fail by status code.
- Response diff between runs, and saved example responses.
- GraphQL mode; WebSocket / Server-Sent Events.
- Shared team workspaces and share links (accounts are in place).
- PWA / offline install.
