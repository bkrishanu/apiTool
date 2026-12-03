"use client";

import * as React from "react";
import { toast } from "sonner";
import { Boxes, Check, ChevronDown, Database, FilePlus2, KeyRound, Loader2, Network, RefreshCw, Search, ShieldAlert, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { dialogs } from "@/components/dialogs/dialog-host";
import { AEP_HELPER_COLLECTION, createAepEnvironment, envValue, isAepEnvironment, listSandboxes, type Sandbox } from "@/lib/aep-client";
import { aepAuth } from "@/lib/aep";
import { fetchTokenNow, tokenStatus } from "@/lib/execute";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/store/workspace";

function useNow(ms = 30_000) {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

function formatRemaining(ms: number): string {
  if (ms <= 0) return "expired";
  const min = Math.round(ms / 60_000);
  if (min < 60) return `${min}m`;
  return `${Math.floor(min / 60)}h ${min % 60}m`;
}

function useActiveEnv() {
  return useWorkspace((s) => s.environments.find((e) => e.id === s.activeEnvironmentId));
}

/** Token status for the active AEP environment, with "get new token". */
export function TokenIndicator() {
  const env = useActiveEnv();
  const tokens = useWorkspace((s) => s.tokens);
  const setToken = useWorkspace((s) => s.setToken);
  const now = useNow();
  const [busy, setBusy] = React.useState(false);
  const status = React.useMemo(() => (env ? tokenStatus(aepAuth(), AEP_HELPER_COLLECTION, env.id) : {}), [env, tokens]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!env) return null;

  const remaining = status.expiresAt ? status.expiresAt - now : undefined;
  const pasted = !status.cacheKey && !!envValue(env, "ACCESS_TOKEN");
  const tone = remaining !== undefined && remaining > 10 * 60_000 ? "ok" : remaining !== undefined && remaining > 0 ? "warn" : pasted ? "manual" : "none";
  const label =
    tone === "ok" || tone === "warn" ? formatRemaining(remaining!) : tone === "manual" ? "pasted" : remaining !== undefined ? "expired" : "no token";

  const getToken = async () => {
    setBusy(true);
    try {
      await fetchTokenNow(aepAuth(), AEP_HELPER_COLLECTION, env.id);
      toast.success(`New access token saved to {{ACCESS_TOKEN}} in “${env.name}”`);
    } catch (e) {
      toast.error("Could not get a token", { description: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const clientId = envValue(env, "CLIENT_ID");
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="gap-1.5 px-2" aria-label="Access token status">
          <KeyRound
            className={cn(tone === "ok" ? "text-success" : tone === "warn" ? "text-warning" : tone === "manual" ? "text-primary" : "text-muted-foreground")}
          />
          <span className="hidden text-xs tabular-nums xl:inline">{label}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 text-sm">
        <div className="flex items-center gap-2 font-medium">
          <KeyRound className="size-4 text-primary" /> Access token · {env.name}
        </div>
        <dl className="mt-3 grid grid-cols-[96px_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-xs">
          <dt className="text-muted-foreground">Client ID</dt>
          <dd className="truncate font-mono">
            {clientId ? `${clientId.slice(0, 6)}…${clientId.slice(-4)}` : <span className="text-destructive">not set</span>}
          </dd>
          <dt className="text-muted-foreground">IMS org</dt>
          <dd className="truncate font-mono">{envValue(env, "IMS_ORG") || <span className="text-destructive">not set</span>}</dd>
          <dt className="text-muted-foreground">Status</dt>
          <dd>
            {tone === "ok" || tone === "warn"
              ? `valid for ${formatRemaining(remaining!)} (until ${new Date(status.expiresAt!).toLocaleTimeString()})`
              : tone === "manual"
                ? "using the pasted {{ACCESS_TOKEN}}"
                : remaining !== undefined
                  ? "expired — refreshed on next send"
                  : "none yet — fetched on first send"}
          </dd>
        </dl>
        <p className="mt-3 text-[11px] text-muted-foreground">
          Tokens are fetched with OAuth Server-to-Server and saved to <code className="font-mono">{"{{ACCESS_TOKEN}}"}</code> in the environment that was active
          when the request was sent. Each environment (project) keeps its own token.
        </p>
        {status.reason && status.reason !== "manual" && (
          <p className="mt-2 flex items-start gap-1.5 text-[11px] text-warning">
            <ShieldAlert className="mt-px size-3.5 shrink-0" /> {status.reason}
          </p>
        )}
        <div className="mt-3 flex justify-end gap-2">
          {status.cacheKey && remaining !== undefined && (
            <Button size="xs" variant="ghost" onClick={() => setToken(status.cacheKey!, null)}>
              Clear cached token
            </Button>
          )}
          <Button size="xs" onClick={getToken} disabled={busy || !status.cacheKey}>
            {busy ? <Loader2 className="animate-spin" /> : <RefreshCw />} Get new token
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

const sandboxCache = new Map<string, Sandbox[]>();

/** Sandbox switcher: lists sandboxes from the Sandbox API and sets {{SANDBOX_NAME}}. */
export function SandboxSwitcher() {
  const env = useActiveEnv();
  const setVariableValue = useWorkspace((s) => s.setVariableValue);
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [, force] = React.useState(0);
  const current = envValue(env, "SANDBOX_NAME");
  const cacheKey = env ? `${env.id}|${envValue(env, "CLIENT_ID")}|${envValue(env, "IMS_ORG")}` : "";
  const sandboxes = sandboxCache.get(cacheKey);

  const load = React.useCallback(
    async (refresh = false) => {
      if (!env || (!refresh && sandboxCache.has(cacheKey))) return;
      setLoading(true);
      setError(null);
      try {
        sandboxCache.set(cacheKey, await listSandboxes());
        force((n) => n + 1);
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setLoading(false);
      }
    },
    [env, cacheKey],
  );

  if (!env) return null;
  const choose = (name: string) => {
    setVariableValue("environment", "SANDBOX_NAME", name, { environmentId: env.id });
    toast.success(`Sandbox set to “${name}”`);
    setOpen(false);
    setQuery("");
  };
  const q = query.trim().toLowerCase();
  const list = (sandboxes ?? []).filter((s) => !q || s.name.toLowerCase().includes(q) || s.title?.toLowerCase().includes(q));

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) void load();
      }}
    >
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button variant="outline" size="sm" className="max-w-40 gap-1.5 px-2" aria-label="Sandbox">
              <Boxes className="text-muted-foreground" />
              <span className="truncate text-xs">{current || "sandbox"}</span>
              <ChevronDown className="size-3 text-muted-foreground" />
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent>AEP sandbox ({"{{SANDBOX_NAME}}"})</TooltipContent>
      </Tooltip>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="flex items-center gap-2 border-b px-3 py-2">
          <Search className="size-3.5 text-muted-foreground" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && query.trim()) choose(list[0]?.name ?? query.trim().toLowerCase());
            }}
            placeholder="Find or type a sandbox name"
            className="h-7 flex-1 bg-transparent text-sm outline-none"
          />
          <Button size="icon-xs" variant="ghost" aria-label="Refresh sandboxes" onClick={() => void load(true)} disabled={loading}>
            {loading ? <Loader2 className="animate-spin" /> : <RefreshCw />}
          </Button>
        </div>
        <div className="max-h-72 overflow-auto p-1">
          {error && <p className="px-2 py-2 text-xs text-destructive">{error}</p>}
          {loading && !sandboxes && <p className="px-2 py-3 text-xs text-muted-foreground">Loading sandboxes…</p>}
          {list.map((s) => (
            <button
              key={s.name}
              type="button"
              onClick={() => choose(s.name)}
              className={cn("flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-muted", s.name === current && "bg-primary/10")}
            >
              <span className="w-4">{s.name === current && <Check className="size-3.5 text-primary" />}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-mono text-[12.5px]">{s.name}</span>
                {s.title && s.title !== s.name && <span className="block truncate text-[11px] text-muted-foreground">{s.title}</span>}
              </span>
              {s.type && <span className="rounded bg-muted px-1.5 text-[10px] text-muted-foreground uppercase">{s.type}</span>}
            </button>
          ))}
          {query.trim() && !list.some((s) => s.name === query.trim().toLowerCase()) && (
            <button
              type="button"
              onClick={() => choose(query.trim().toLowerCase())}
              className="w-full rounded px-2 py-1.5 text-left text-xs text-muted-foreground hover:bg-muted"
            >
              Use “{query.trim().toLowerCase()}”
            </button>
          )}
          {sandboxes && !list.length && !query && <p className="px-2 py-3 text-xs text-muted-foreground">No sandboxes returned for this credential.</p>}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** AEP tools menu (Query Service, schema browser, another project). */
export function AepToolsMenu() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="gap-1.5 px-2" aria-label="AEP tools">
          <Sparkles className="text-primary" />
          <span className="hidden text-xs lg:inline">Tools</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="text-xs">Adobe Experience Platform</DropdownMenuLabel>
        <DropdownMenuItem onSelect={() => dialogs.queryService()}>
          <Database /> Query Service editor
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => dialogs.schemaBrowser()}>
          <Network /> XDM schema browser
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={async () => {
            const name = await dialogs.prompt({
              title: "New AEP environment",
              label: "Name (e.g. the Developer Console project or org)",
              initial: "AEP – Project B",
              confirmText: "Create",
            });
            if (!name) return;
            const id = createAepEnvironment(name);
            useWorkspace.getState().setActiveEnvironment(id);
            dialogs.environment(id);
          }}
        >
          <FilePlus2 /> New AEP environment (another project)
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Everything shown in the top bar when the active environment is an AEP one. */
export function AepBar() {
  const env = useActiveEnv();
  if (!isAepEnvironment(env)) return <AepToolsMenu />;
  return (
    <div className="flex items-center gap-1">
      <AepToolsMenu />
      <div className="hidden items-center gap-1 md:flex">
        <SandboxSwitcher />
        <TokenIndicator />
      </div>
    </div>
  );
}
