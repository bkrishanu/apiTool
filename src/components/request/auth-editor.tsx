"use client";

import * as React from "react";
import { toast } from "sonner";
import { Info, KeyRound, Loader2, RefreshCw, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { VarInput } from "@/components/common/var-input";
import { DEFAULT_AEP_SCOPES, DEFAULT_IMS_HOST } from "@/lib/factories";
import { fetchTokenNow, tokenStatus } from "@/lib/execute";
import type { AdobeImsConfig, AuthConfig, AuthType, Collection, OAuth2Config } from "@/lib/types";
import type { VarMap } from "@/lib/variables";
import { useWorkspace } from "@/store/workspace";

const LABELS: Record<AuthType, string> = {
  inherit: "Inherit from parent",
  none: "No auth",
  bearer: "Bearer token",
  basic: "Basic auth",
  apikey: "API key",
  oauth2: "OAuth 2.0 (client credentials)",
  "adobe-ims": "Adobe IMS (OAuth Server-to-Server)",
};

/** Link a visible label to its control: give the control an id (selects name their trigger instead). */
function withId(children: React.ReactNode, id: string): React.ReactNode {
  if (!React.isValidElement(children) || children.type === Select) return children;
  return React.cloneElement(children as React.ReactElement<{ id?: string }>, { id });
}

function Field({ label, hint, children }: { label: string; hint?: React.ReactNode; children: React.ReactNode }) {
  const id = React.useId();
  return (
    <div className="grid gap-1.5 sm:grid-cols-[180px_minmax(0,1fr)] sm:items-center sm:gap-4">
      <Label htmlFor={id} className="text-xs text-muted-foreground">
        {label}
      </Label>
      <div className="min-w-0">
        {withId(children, id)}
        {hint && <p className="mt-1 text-[11px] text-muted-foreground">{hint}</p>}
      </div>
    </div>
  );
}

function defaultsFor(type: AuthType): AuthConfig {
  switch (type) {
    case "bearer":
      return { type, bearer: { token: "" } };
    case "basic":
      return { type, basic: { username: "", password: "" } };
    case "apikey":
      return { type, apikey: { key: "", value: "", addTo: "header" } };
    case "oauth2":
      return { type, oauth2: { tokenUrl: "", clientId: "", clientSecret: "", scope: "", clientAuthentication: "body", tokenVariable: "ACCESS_TOKEN" } };
    case "adobe-ims":
      return {
        type,
        adobeIms: {
          imsHost: "{{IMS_HOST}}",
          clientId: "{{CLIENT_ID}}",
          clientSecret: "{{CLIENT_SECRET}}",
          scopes: "{{SCOPES}}",
          tokenVariable: "ACCESS_TOKEN",
          autoFetch: true,
        },
      };
    default:
      return { type };
  }
}

function useNow(intervalMs = 15_000) {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

function TokenPanel({ auth, collection, variable }: { auth: AuthConfig; collection?: Collection; variable: string }) {
  const [busy, setBusy] = React.useState(false);
  const tokens = useWorkspace((s) => s.tokens);
  const setToken = useWorkspace((s) => s.setToken);
  const now = useNow();
  const status = React.useMemo(() => tokenStatus(auth, collection), [auth, collection, tokens]); // eslint-disable-line react-hooks/exhaustive-deps
  const remaining = status.expiresAt ? status.expiresAt - now : undefined;

  const getToken = async () => {
    setBusy(true);
    try {
      const r = await fetchTokenNow(auth, collection);
      toast.success(`New access token stored in {{${r.variable}}}`);
    } catch (e) {
      toast.error("Could not get a token", { description: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-md border bg-muted/30 px-3 py-2 text-xs">
      <KeyRound className="size-4 text-primary" />
      <span className="text-muted-foreground">
        {remaining === undefined ? (
          <>No cached token. One is fetched automatically on send.</>
        ) : remaining > 0 ? (
          <>
            Token cached in <code className="font-mono">{`{{${variable}}}`}</code> · expires in{" "}
            <strong className="text-foreground">{Math.max(1, Math.round(remaining / 60000))} min</strong>
          </>
        ) : (
          <>Cached token expired — a new one is fetched on send.</>
        )}
      </span>
      <div className="ml-auto flex gap-1.5">
        {status.cacheKey && remaining !== undefined && (
          <Button size="xs" variant="ghost" onClick={() => setToken(status.cacheKey!, null)}>
            Clear
          </Button>
        )}
        <Button size="xs" variant="outline" onClick={getToken} disabled={busy}>
          {busy ? <Loader2 className="animate-spin" /> : <RefreshCw />}
          Get new token
        </Button>
      </div>
    </div>
  );
}

export function AuthEditor({
  auth,
  onChange,
  vars,
  collection,
  inheritedFrom,
  onOpenSource,
  allowInherit = true,
  readOnly,
}: {
  auth: AuthConfig;
  onChange: (auth: AuthConfig) => void;
  vars: VarMap;
  collection?: Collection;
  /** Effective auth when `inherit` is selected. */
  inheritedFrom?: { auth: AuthConfig; source: string; level?: string };
  /** Opens the folder / collection settings where the inherited auth is defined. */
  onOpenSource?: () => void;
  allowInherit?: boolean;
  readOnly?: boolean;
}) {
  const types = (Object.keys(LABELS) as AuthType[]).filter((t) => allowInherit || t !== "inherit");
  const vi = (value: string, set: (v: string) => void, opts: { placeholder?: string; masked?: boolean } = {}) => (
    <VarInput vars={vars} value={value} onValueChange={set} placeholder={opts.placeholder} masked={opts.masked} readOnly={readOnly} />
  );

  const ims = auth.adobeIms;
  const setIms = (patch: Partial<AdobeImsConfig>) => onChange({ ...auth, adobeIms: { ...(ims as AdobeImsConfig), ...patch } });
  const o2 = auth.oauth2;
  const setO2 = (patch: Partial<OAuth2Config>) => onChange({ ...auth, oauth2: { ...(o2 as OAuth2Config), ...patch } });

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <Field label="Type">
        <Select value={auth.type} onValueChange={(v) => onChange(auth.type === v ? auth : defaultsFor(v as AuthType))} disabled={readOnly}>
          <SelectTrigger className="w-full sm:w-80" aria-label="Auth type">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {types.map((t) => (
              <SelectItem key={t} value={t}>
                {LABELS[t]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>

      {auth.type === "inherit" && (
        <div className="flex flex-wrap items-start gap-2 rounded-md border bg-muted/30 px-3 py-2.5 text-xs text-muted-foreground">
          <Info className="mt-0.5 size-4 shrink-0" />
          <span className="min-w-0 flex-1">
            {inheritedFrom && inheritedFrom.auth.type !== "none" ? (
              <>
                Uses <strong className="text-foreground">{LABELS[inheritedFrom.auth.type]}</strong> from {inheritedFrom.source}.{" "}
                {collection?.readOnly
                  ? "This is a read-only AEP template: fork the collection (⋯ menu) to change it, or pick a different type above for just this request."
                  : `Change it in the ${inheritedFrom.level === "folder" ? "folder" : "collection"} settings, or pick a different type above for just this request.`}
              </>
            ) : (
              <>The parent folder / collection has no auth, so no credentials are sent.</>
            )}
          </span>
          {onOpenSource && inheritedFrom && inheritedFrom.auth.type !== "none" && (
            <Button size="xs" variant="outline" onClick={onOpenSource}>
              <Settings2 /> {collection?.readOnly ? "View" : "Open"} {inheritedFrom.level === "folder" ? "folder" : "collection"} settings
            </Button>
          )}
        </div>
      )}

      {auth.type === "none" && <p className="text-xs text-muted-foreground">This request does not send any authorization.</p>}

      {auth.type === "bearer" && (
        <Field label="Token">{vi(auth.bearer?.token ?? "", (v) => onChange({ ...auth, bearer: { token: v } }), { placeholder: "{{ACCESS_TOKEN}}" })}</Field>
      )}

      {auth.type === "basic" && (
        <>
          <Field label="Username">
            {vi(auth.basic?.username ?? "", (v) => onChange({ ...auth, basic: { username: v, password: auth.basic?.password ?? "" } }))}
          </Field>
          <Field label="Password">
            {vi(auth.basic?.password ?? "", (v) => onChange({ ...auth, basic: { username: auth.basic?.username ?? "", password: v } }), { masked: true })}
          </Field>
        </>
      )}

      {auth.type === "apikey" && (
        <>
          <Field label="Key">
            {vi(auth.apikey?.key ?? "", (v) => onChange({ ...auth, apikey: { ...auth.apikey!, key: v } }), { placeholder: "x-api-key" })}
          </Field>
          <Field label="Value">{vi(auth.apikey?.value ?? "", (v) => onChange({ ...auth, apikey: { ...auth.apikey!, value: v } }))}</Field>
          <Field label="Add to">
            <Select
              value={auth.apikey?.addTo ?? "header"}
              onValueChange={(v) => onChange({ ...auth, apikey: { ...auth.apikey!, addTo: v as "header" | "query" } })}
              disabled={readOnly}
            >
              <SelectTrigger className="w-40" aria-label="Add API key to">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="header">Header</SelectItem>
                <SelectItem value="query">Query params</SelectItem>
              </SelectContent>
            </Select>
          </Field>
        </>
      )}

      {auth.type === "oauth2" && o2 && (
        <>
          <Field label="Access token URL">{vi(o2.tokenUrl, (v) => setO2({ tokenUrl: v }), { placeholder: "https://auth.example.com/oauth/token" })}</Field>
          <Field label="Client ID">{vi(o2.clientId, (v) => setO2({ clientId: v }))}</Field>
          <Field label="Client secret">{vi(o2.clientSecret, (v) => setO2({ clientSecret: v }), { masked: !o2.clientSecret.includes("{{") })}</Field>
          <Field label="Scope">{vi(o2.scope, (v) => setO2({ scope: v }))}</Field>
          <Field label="Client authentication">
            <Select value={o2.clientAuthentication} onValueChange={(v) => setO2({ clientAuthentication: v as "body" | "basic" })} disabled={readOnly}>
              <SelectTrigger className="w-64" aria-label="Client authentication">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="body">Send credentials in body</SelectItem>
                <SelectItem value="basic">Send as Basic auth header</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <Field label="Store token in" hint="The token is saved to this variable in the active environment.">
            {vi(o2.tokenVariable, (v) => setO2({ tokenVariable: v.replace(/[{}\s]/g, "") }))}
          </Field>
          {!readOnly && <TokenPanel auth={auth} collection={collection} variable={o2.tokenVariable} />}
        </>
      )}

      {auth.type === "adobe-ims" && ims && (
        <>
          <Field
            label="Fetch token automatically"
            hint={
              ims.autoFetch
                ? "Uses OAuth Server-to-Server (client credentials) and refreshes before expiry."
                : `Paste a token into {{${ims.tokenVariable}}} — it is sent as-is.`
            }
          >
            <Switch checked={ims.autoFetch} onCheckedChange={(v) => setIms({ autoFetch: v })} disabled={readOnly} />
          </Field>
          {ims.autoFetch && (
            <>
              <Field label="Client ID">{vi(ims.clientId, (v) => setIms({ clientId: v }), { placeholder: "{{CLIENT_ID}}" })}</Field>
              <Field label="Client secret">
                {vi(ims.clientSecret, (v) => setIms({ clientSecret: v }), {
                  placeholder: "{{CLIENT_SECRET}}",
                  masked: !ims.clientSecret.includes("{{") && ims.clientSecret !== "",
                })}
              </Field>
              <Field label="Scopes" hint={`Default for AEP: ${DEFAULT_AEP_SCOPES}`}>
                {vi(ims.scopes, (v) => setIms({ scopes: v }), { placeholder: "{{SCOPES}}" })}
              </Field>
              <Field label="IMS host">{vi(ims.imsHost, (v) => setIms({ imsHost: v }), { placeholder: DEFAULT_IMS_HOST })}</Field>
            </>
          )}
          <Field label="Token variable">{vi(ims.tokenVariable, (v) => setIms({ tokenVariable: v.replace(/[{}\s]/g, "") }))}</Field>
          {ims.autoFetch && !readOnly && <TokenPanel auth={auth} collection={collection} variable={ims.tokenVariable} />}
        </>
      )}
    </div>
  );
}
