"use client";

import * as React from "react";
import { toast } from "sonner";
import { KeyRound, Loader2, RefreshCw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { isAepEnvironment } from "@/lib/aep-client";
import { aepAuth } from "@/lib/aep";
import { fetchTokenNow, renewTokenTimer, tokenStatus, tokenTimerIsCurrent } from "@/lib/execute";
import type { TokenTimer } from "@/lib/types";
import { cn } from "@/lib/utils";
import { tokenTimerKey, useWorkspace } from "@/store/workspace";

function useNow(ms: number) {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return [now, setNow] as const;
}

export function formatRemaining(ms: number): string {
  if (ms <= 0) return "expired";
  const totalSec = Math.floor(ms / 1000);
  if (totalSec < 120) return `${totalSec}s`;
  const min = Math.floor(totalSec / 60);
  if (min < 60) return `${min}m`;
  return `${Math.floor(min / 60)}h ${min % 60}m`;
}

type Tone = "ok" | "warn" | "expired" | "none";
function toneOf(remaining: number | undefined): Tone {
  if (remaining === undefined) return "none";
  if (remaining <= 0) return "expired";
  return remaining > 5 * 60_000 ? "ok" : "warn";
}
const TONE_CLASS: Record<Tone, string> = {
  ok: "text-success",
  warn: "text-warning",
  expired: "text-destructive",
  none: "text-muted-foreground",
};

/**
 * Top-bar access-token countdown for the active environment. Shows every token obtained for it —
 * by OAuth 2.0 / Adobe IMS auth, or by any request whose response carried `access_token` + `expires_in`.
 */
export function TokenIndicator() {
  const activeId = useWorkspace((s) => s.activeEnvironmentId);
  const env = useWorkspace((s) => s.environments.find((e) => e.id === s.activeEnvironmentId));
  const tokenTimers = useWorkspace((s) => s.tokenTimers);
  const tokens = useWorkspace((s) => s.tokens);
  const clearTokenTimer = useWorkspace((s) => s.clearTokenTimer);
  const [now, setNow] = useNow(5_000);
  const [busy, setBusy] = React.useState<string | null>(null);

  // a new token shows its full lifetime immediately, not on the next tick
  React.useEffect(() => setNow(Date.now()), [tokenTimers, tokens, setNow]);

  const timers = React.useMemo(
    () =>
      Object.values(tokenTimers)
        .filter((t) => t.environmentId === (activeId ?? null) && tokenTimerIsCurrent(t))
        .sort((a, b) => b.obtainedAt - a.obtainedAt),
    [tokenTimers, activeId, env], // eslint-disable-line react-hooks/exhaustive-deps -- env: a hand-edited token makes its timer stale
  );
  const aep = isAepEnvironment(env);
  // AEP environment without a recorded timer yet (e.g. a token cached before timers existed)
  const aepStatus = React.useMemo(() => (aep && env ? tokenStatus(aepAuth(), undefined, env.id) : undefined), [aep, env, tokens]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!timers.length && !aep) return null;

  const primary = timers[0];
  const fallbackExpiry = !primary && aepStatus?.expiresAt ? aepStatus.expiresAt : undefined;
  const remaining = primary ? primary.expiresAt - now : fallbackExpiry ? fallbackExpiry - now : undefined;
  const tone = toneOf(remaining);
  const label = remaining === undefined ? "no token" : formatRemaining(remaining);

  const renew = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    try {
      await fn();
      toast.success(`New access token saved${env ? ` in “${env.name}”` : ""}`);
    } catch (e) {
      toast.error("Could not get a token", { description: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="gap-1.5 px-2" aria-label="Access token status" data-token-tone={tone}>
          <KeyRound className={TONE_CLASS[tone]} />
          <span className={cn("text-xs tabular-nums", tone === "expired" && "text-destructive")}>{label}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 text-sm">
        <div className="flex items-center gap-2 font-medium">
          <KeyRound className="size-4 text-primary" /> Access token{timers.length > 1 ? "s" : ""} · {env?.name ?? "No environment"}
        </div>

        {timers.map((t) => (
          <TimerRow
            key={tokenTimerKey(t)}
            timer={t}
            now={now}
            busy={busy === tokenTimerKey(t)}
            onRenew={() => renew(tokenTimerKey(t), () => renewTokenTimer(t))}
            onDismiss={() => clearTokenTimer(tokenTimerKey(t))}
          />
        ))}

        {!timers.length && aep && env && (
          <div className="mt-3 flex flex-col gap-2 text-xs">
            <p>
              {fallbackExpiry && remaining !== undefined
                ? remaining > 0
                  ? `valid for ${formatRemaining(remaining)} (until ${new Date(fallbackExpiry).toLocaleTimeString()})`
                  : "expired — refreshed on next send"
                : "none yet — fetched on first send"}
            </p>
            {aepStatus?.reason && aepStatus.reason !== "manual" && <p className="text-warning">{aepStatus.reason}</p>}
            <div className="flex justify-end">
              <Button
                size="xs"
                disabled={busy === "aep" || !aepStatus?.cacheKey}
                onClick={() => renew("aep", () => fetchTokenNow(aepAuth(), undefined, env.id))}
              >
                {busy === "aep" ? <Loader2 className="animate-spin" /> : <RefreshCw />} Get new token
              </Button>
            </div>
          </div>
        )}

        <p className="mt-3 text-[11px] text-muted-foreground">
          The timer starts as soon as a token is fetched — by OAuth 2.0 / Adobe IMS auth, or by any request whose response contains{" "}
          <code className="font-mono">access_token</code> and <code className="font-mono">expires_in</code>. Each environment keeps its own tokens.
        </p>
      </PopoverContent>
    </Popover>
  );
}

function TimerRow({ timer, now, busy, onRenew, onDismiss }: { timer: TokenTimer; now: number; busy: boolean; onRenew: () => void; onDismiss: () => void }) {
  const remaining = timer.expiresAt - now;
  const tone = toneOf(remaining);
  const lifetime = Math.max(1, timer.expiresAt - timer.obtainedAt);
  const pct = Math.max(0, Math.min(100, (remaining / lifetime) * 100));
  return (
    <div className="mt-3 rounded-md border p-2.5 text-xs" data-token-timer={timer.variable ?? timer.label}>
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate font-medium" title={timer.label}>
          {timer.label}
        </span>
        <Button size="icon-xs" variant="ghost" aria-label="Dismiss timer" className="text-muted-foreground" onClick={onDismiss}>
          <X />
        </Button>
      </div>
      {timer.variable && (
        <div className="mt-0.5 text-muted-foreground">
          saved to <code className="font-mono">{`{{${timer.variable}}}`}</code>
        </div>
      )}
      <div className={cn("mt-1.5", TONE_CLASS[tone])}>
        {remaining > 0 ? `valid for ${formatRemaining(remaining)} (until ${new Date(timer.expiresAt).toLocaleTimeString()})` : "expired"}
      </div>
      <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-muted">
        <div
          className={cn("h-full rounded-full transition-[width]", tone === "ok" ? "bg-success" : tone === "warn" ? "bg-warning" : "bg-destructive")}
          style={{ width: `${pct}%` }}
        />
      </div>
      <div className="mt-2 flex justify-end">
        <Button size="xs" onClick={onRenew} disabled={busy || !timer.renew} title={timer.renew ? undefined : "Send the request that returned this token again"}>
          {busy ? <Loader2 className="animate-spin" /> : <RefreshCw />} Get new token
        </Button>
      </div>
    </div>
  );
}
