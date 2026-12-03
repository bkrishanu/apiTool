import { DEFAULT_AEP_SCOPES, DEFAULT_IMS_HOST, adobeImsAuth } from "./factories";
import type { AuthConfig, KeyValue, Variable } from "./types";

export const AEP_ENVIRONMENT_NAME = "AEP";

/** Variables for the "AEP" environment template. [key, default value, secret, description] */
export const AEP_ENV_TEMPLATE: [string, string, boolean, string][] = [
  ["PLATFORM_GATEWAY", "https://platform.adobe.io", false, "Experience Platform gateway"],
  ["IMS_HOST", DEFAULT_IMS_HOST, false, "Adobe IMS host for access tokens"],
  ["CLIENT_ID", "", false, "Adobe Developer Console → project → OAuth Server-to-Server → Client ID (also the x-api-key)"],
  ["CLIENT_SECRET", "", true, "OAuth Server-to-Server client secret"],
  ["IMS_ORG", "", false, "Organization ID, e.g. ABC123@AdobeOrg (x-gw-ims-org-id)"],
  ["SANDBOX_NAME", "prod", false, "Sandbox name (x-sandbox-name), all lowercase"],
  ["SCOPES", DEFAULT_AEP_SCOPES, false, "Comma-separated scopes from the Developer Console credential"],
  ["ACCESS_TOKEN", "", true, "Filled automatically; or paste a token and turn off auto-fetch"],
  ["REACTOR_GATEWAY", "https://reactor.adobe.io", false, "Tags (Reactor) API host"],
  ["DCS_GATEWAY", "https://dcs.adobedc.net", false, "Streaming ingestion (Data Collection) host"],
  ["EXPERIENCE_GATEWAY", "https://experience.adobe.io", false, "Unified Tags API host"],
];

export function aepEnvironmentVariables(makeId: () => string): Variable[] {
  return AEP_ENV_TEMPLATE.map(([key, value, secret, description]) => ({
    id: makeId(),
    key,
    value,
    enabled: true,
    description,
    ...(secret ? { secret: true } : {}),
  }));
}

export function aepCollectionHeaders(makeId: (key: string) => string, opts: { sandbox: boolean }): KeyValue[] {
  const headers: KeyValue[] = [
    { id: makeId("x-api-key"), key: "x-api-key", value: "{{CLIENT_ID}}", enabled: true },
    { id: makeId("x-gw-ims-org-id"), key: "x-gw-ims-org-id", value: "{{IMS_ORG}}", enabled: true },
  ];
  if (opts.sandbox) headers.push({ id: makeId("x-sandbox-name"), key: "x-sandbox-name", value: "{{SANDBOX_NAME}}", enabled: true });
  return headers;
}

export function aepAuth(): AuthConfig {
  return adobeImsAuth();
}

/** Map an Adobe API origin to the environment variable used in generated URLs. */
export function mapAdobeOrigin(origin: string): string {
  const host = origin.replace(/^https?:\/\//i, "").toLowerCase();
  if (host === "platform.adobe.io" || host === "platform-stage.adobe.io" || host === "environment.adobe.io") return "{{PLATFORM_GATEWAY}}";
  if (host === "reactor.adobe.io") return "{{REACTOR_GATEWAY}}";
  if (host === "dcs.adobedc.net") return "{{DCS_GATEWAY}}";
  if (host === "experience.adobe.io") return "{{EXPERIENCE_GATEWAY}}";
  return origin;
}
