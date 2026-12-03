import { newId } from "./id";
import type { AuthConfig, Capture, Collection, Environment, FolderItem, KeyValue, RequestBody, RequestItem, Variable } from "./types";

export function kv(key = "", value = "", enabled = true, description?: string): KeyValue {
  return { id: newId(), key, value, enabled, ...(description ? { description } : {}) };
}

export function variable(key = "", value = "", secret = false, enabled = true): Variable {
  return { id: newId(), key, value, enabled, ...(secret ? { secret } : {}) };
}

export function emptyBody(): RequestBody {
  return { mode: "none", raw: "", rawLanguage: "json", formData: [], urlencoded: [] };
}

export function inheritAuth(): AuthConfig {
  return { type: "inherit" };
}

export function noAuth(): AuthConfig {
  return { type: "none" };
}

export function newRequest(partial: Partial<RequestItem> = {}): RequestItem {
  return {
    kind: "request",
    id: newId("req"),
    name: "New Request",
    method: "GET",
    url: "",
    params: [],
    pathVariables: [],
    headers: [],
    auth: inheritAuth(),
    body: emptyBody(),
    captures: [],
    ...partial,
  };
}

export function newFolder(name = "New Folder", items: FolderItem["items"] = []): FolderItem {
  return { kind: "folder", id: newId("fld"), name, auth: inheritAuth(), items };
}

export function newCollection(name = "New Collection", partial: Partial<Collection> = {}): Collection {
  const now = Date.now();
  return {
    id: newId("col"),
    name,
    auth: noAuth(),
    headers: [],
    variables: [],
    items: [],
    createdAt: now,
    updatedAt: now,
    ...partial,
  };
}

export function newEnvironment(name = "New Environment", variables: Variable[] = []): Environment {
  return { id: newId("env"), name, variables };
}

export function newCapture(partial: Partial<Capture> = {}): Capture {
  return {
    id: newId(),
    enabled: true,
    variable: "",
    source: "body",
    path: "",
    scope: "environment",
    ...partial,
  };
}

export const DEFAULT_IMS_HOST = "https://ims-na1.adobelogin.com";
export const DEFAULT_AEP_SCOPES = "openid,AdobeID,read_organizations,additional_info.projectedProductContext,session";

export function adobeImsAuth(): AuthConfig {
  return {
    type: "adobe-ims",
    adobeIms: {
      imsHost: "{{IMS_HOST}}",
      clientId: "{{CLIENT_ID}}",
      clientSecret: "{{CLIENT_SECRET}}",
      scopes: "{{SCOPES}}",
      tokenVariable: "ACCESS_TOKEN",
      autoFetch: true,
    },
  };
}
