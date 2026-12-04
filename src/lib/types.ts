export const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"] as const;
export type HttpMethod = (typeof HTTP_METHODS)[number];

export interface KeyValue {
  id: string;
  key: string;
  value: string;
  enabled: boolean;
  description?: string;
}

export interface Variable extends KeyValue {
  /** Masked in the UI and in "mask secrets" exports / cURL. */
  secret?: boolean;
}

export interface FormField extends KeyValue {
  kind: "text" | "file";
  fileName?: string;
  fileType?: string;
  /** base64-encoded file content (kept small; files are stored in the browser). */
  fileData?: string;
}

export const AUTH_TYPES = ["inherit", "none", "bearer", "basic", "apikey", "oauth2", "adobe-ims"] as const;
export type AuthType = (typeof AUTH_TYPES)[number];

export interface OAuth2Config {
  tokenUrl: string;
  clientId: string;
  clientSecret: string;
  scope: string;
  /** Send client credentials in the body (default) or as an HTTP Basic header. */
  clientAuthentication: "body" | "basic";
  /** Variable that receives the access token so it can be reused ({{ACCESS_TOKEN}}). */
  tokenVariable: string;
}

export interface AdobeImsConfig {
  /** Adobe IMS host, e.g. https://ims-na1.adobelogin.com */
  imsHost: string;
  clientId: string;
  clientSecret: string;
  scopes: string;
  /** Variable holding the token. Used as-is when auto-fetch is off (paste-a-token mode). */
  tokenVariable: string;
  /** Fetch / refresh the token automatically with OAuth Server-to-Server when it is missing or expired. */
  autoFetch: boolean;
}

export interface AuthConfig {
  type: AuthType;
  bearer?: { token: string };
  basic?: { username: string; password: string };
  apikey?: { key: string; value: string; addTo: "header" | "query" };
  oauth2?: OAuth2Config;
  adobeIms?: AdobeImsConfig;
}

export const RAW_LANGUAGES = ["json", "text", "xml", "html", "javascript"] as const;
export type RawLanguage = (typeof RAW_LANGUAGES)[number];

export const BODY_MODES = ["none", "raw", "form-data", "urlencoded", "binary"] as const;
export type BodyMode = (typeof BODY_MODES)[number];

export interface RequestBody {
  mode: BodyMode;
  raw: string;
  rawLanguage: RawLanguage;
  formData: FormField[];
  urlencoded: KeyValue[];
  binary?: { fileName: string; fileType: string; data: string };
}

export type CaptureSource = "body" | "header" | "status";
export type VariableScope = "environment" | "collection" | "global";

/** Extract a value from a response into a variable (request chaining). */
export interface Capture {
  id: string;
  enabled: boolean;
  variable: string;
  source: CaptureSource;
  /** Dot / bracket path into the JSON body (e.g. `access_token`, `children[0].id`) or a header name. */
  path: string;
  scope: VariableScope;
}

export interface HeaderOverride {
  value?: string;
  disabled?: boolean;
}

export interface RequestItem {
  kind: "request";
  id: string;
  name: string;
  method: HttpMethod;
  /** Raw URL including the query string (kept in sync with `params`). */
  url: string;
  params: KeyValue[];
  pathVariables: KeyValue[];
  headers: KeyValue[];
  /**
   * Changes to headers inherited from the collection, for this request only, keyed by lower-case
   * header name: a different value, or `disabled` to not send it.
   */
  headerOverrides?: Record<string, HeaderOverride>;
  auth: AuthConfig;
  body: RequestBody;
  captures: Capture[];
  description?: string;
  docsUrl?: string;
}

export interface FolderItem {
  kind: "folder";
  id: string;
  name: string;
  description?: string;
  auth: AuthConfig;
  items: TreeItem[];
}

export type TreeItem = RequestItem | FolderItem;

export interface CollectionSource {
  kind: "aep";
  slug: string;
  specUrl: string;
  docsUrl: string;
}

export interface Collection {
  id: string;
  name: string;
  description?: string;
  auth: AuthConfig;
  /** Headers sent with every request in the collection (requests can override). */
  headers: KeyValue[];
  variables: Variable[];
  items: TreeItem[];
  /** Not editable (e.g. a placeholder for a library collection that has not loaded yet). */
  readOnly?: boolean;
  /** One of the AEP library collections (same id as the library entry). Stored in the workspace once edited. */
  library?: boolean;
  source?: CollectionSource;
  createdAt: number;
  updatedAt: number;
}

export interface Environment {
  id: string;
  name: string;
  variables: Variable[];
  /** Key from ENV_COLORS (src/lib/env-colors.ts); shown in the top bar while the environment is active. */
  color?: string;
}

export interface TokenCacheEntry {
  accessToken: string;
  expiresAt: number;
}

/**
 * An access token obtained for an environment, so the top bar can count down to its expiry.
 * Recorded for tokens fetched by OAuth 2.0 / Adobe IMS auth and for any response that returns
 * `access_token` + `expires_in` (e.g. a "Get token" request with a capture).
 */
export interface TokenTimer {
  environmentId: string | null;
  /** Variable the token was saved to, when known. */
  variable?: string;
  /** Last 8 characters of the token: if the variable no longer ends with them, the timer is stale. */
  tail: string;
  obtainedAt: number;
  expiresAt: number;
  /** What produced it, e.g. the request name or "OAuth 2.0". */
  label: string;
  /** How "Get new token" renews it: re-send the saved request, or re-run the auth's token fetch. */
  renew?: { kind: "request"; collectionId: string; requestId: string } | { kind: "auth"; auth: AuthConfig; collectionId?: string };
}

export interface OpenTab {
  id: string;
  draft: RequestItem;
  /** Where the request is saved. Absent for unsaved scratch requests. */
  origin?: { collectionId: string; requestId: string };
  dirty: boolean;
  /** Opened by a single click; replaced by the next preview until edited or pinned. */
  preview?: boolean;
}

export type HeaderList = [string, string][];

export interface SentRequest {
  method: string;
  url: string;
  headers: HeaderList;
  bodyPreview?: string;
}

export interface ExecResult {
  status: number;
  statusText: string;
  timeMs: number;
  size: number;
  headers: HeaderList;
  /** base64 body */
  body: string;
  truncated?: boolean;
  contentType: string;
  sent: SentRequest;
  via: "proxy" | "direct";
  redirects?: string[];
  finalUrl?: string;
  at: number;
}

export interface HistoryEntry {
  id: string;
  at: number;
  method: HttpMethod;
  url: string;
  status?: number;
  timeMs?: number;
  error?: string;
  request: RequestItem;
  origin?: { collectionId: string; requestId: string };
}

export interface Settings {
  sendMode: "proxy" | "direct";
  timeoutMs: number;
  followRedirects: boolean;
  layout: "stacked" | "side-by-side";
  /** IANA time zone for generated date-times ("UTC" by default). */
  generateTimeZone: string;
}
