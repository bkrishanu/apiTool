"use client";

import * as React from "react";
import { AlertTriangle, CheckCircle2, Clock, Database, History, Info, Loader2, Play, RefreshCw, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { CodeEditor } from "@/components/common/code-editor";
import { aepCall, envValue } from "@/lib/aep-client";
import { formatMs } from "@/lib/response";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/store/workspace";

type Mode = "batch" | "accelerated";

interface QueryInfo {
  id: string;
  state: "SUBMITTED" | "IN_PROGRESS" | "SUCCESS" | "FAILED" | "KILLED" | "TIMEOUT" | string;
  sql?: string;
  effectiveSQL?: string;
  created?: string;
  updated?: string;
  elapsedTime?: number;
  rowCount?: number;
  isCTAS?: boolean;
  isInsertInto?: boolean;
  errors?: { code?: string; message?: string }[];
  request?: { sql?: string; dbName?: string; name?: string };
}

const TERMINAL = new Set(["SUCCESS", "FAILED", "KILLED", "TIMEOUT"]);

function StateBadge({ state }: { state: string }) {
  const tone =
    state === "SUCCESS"
      ? "bg-success/12 text-success"
      : state === "FAILED" || state === "KILLED" || state === "TIMEOUT"
        ? "bg-destructive/10 text-destructive"
        : "bg-primary/10 text-primary";
  const Icon = state === "SUCCESS" ? CheckCircle2 : TERMINAL.has(state) ? XCircle : Loader2;
  return (
    <span className={cn("inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-semibold", tone)}>
      <Icon className={cn("size-3", !TERMINAL.has(state) && "animate-spin")} /> {state}
    </span>
  );
}

function ResultsTable({ rows }: { rows: Record<string, unknown>[] }) {
  if (!rows.length) return <p className="py-6 text-center text-xs text-muted-foreground">The query returned no rows.</p>;
  const columns = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const cell = (v: unknown) =>
    v === null || v === undefined ? <span className="text-muted-foreground">null</span> : typeof v === "object" ? JSON.stringify(v) : String(v);
  return (
    <div className="overflow-auto rounded-md border">
      <table className="w-full border-collapse text-[12px]">
        <thead className="sticky top-0 bg-muted">
          <tr>
            {columns.map((c) => (
              <th key={c} className="border-b px-2 py-1.5 text-left font-mono font-medium whitespace-nowrap">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b last:border-b-0 hover:bg-muted/40">
              {columns.map((c) => (
                <td key={c} className="max-w-80 truncate px-2 py-1 font-mono" title={typeof r[c] === "object" ? JSON.stringify(r[c]) : String(r[c] ?? "")}>
                  {cell(r[c])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function QueryServiceDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const env = useWorkspace((s) => s.environments.find((e) => e.id === s.activeEnvironmentId));
  const sandbox = envValue(env, "SANDBOX_NAME") || "prod";
  const [mode, setMode] = React.useState<Mode>("batch");
  const [sql, setSql] = React.useState("SELECT * FROM my_dataset LIMIT 10;");
  const [dbName, setDbName] = React.useState("");
  const [running, setRunning] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [query, setQuery] = React.useState<QueryInfo | null>(null);
  const [rows, setRows] = React.useState<Record<string, unknown>[] | null>(null);
  const [recent, setRecent] = React.useState<QueryInfo[] | null>(null);
  const [recentLoading, setRecentLoading] = React.useState(false);
  const pollRef = React.useRef<AbortController | null>(null);
  const effectiveDb = dbName.trim() || (mode === "batch" ? `${sandbox}:all` : "");

  React.useEffect(() => () => pollRef.current?.abort(), []);

  const loadRecent = React.useCallback(async () => {
    setRecentLoading(true);
    try {
      const { data } = await aepCall<{ queries?: QueryInfo[] }>("GET", "/data/foundation/query/queries?orderby=-created&limit=20");
      setRecent(data?.queries ?? []);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRecentLoading(false);
    }
  }, []);

  const poll = async (id: string) => {
    pollRef.current?.abort();
    const ctrl = new AbortController();
    pollRef.current = ctrl;
    for (let i = 0; i < 600 && !ctrl.signal.aborted; i++) {
      try {
        const { data } = await aepCall<QueryInfo>("GET", `/data/foundation/query/queries/${encodeURIComponent(id)}`, { signal: ctrl.signal });
        if (ctrl.signal.aborted) return;
        setQuery(data);
        if (TERMINAL.has(data.state)) return;
      } catch (e) {
        if (!ctrl.signal.aborted) setError((e as Error).message);
        return;
      }
      await new Promise((r) => setTimeout(r, i < 10 ? 1500 : 4000));
    }
  };

  const run = async () => {
    if (!sql.trim() || running) return;
    setRunning(true);
    setError(null);
    setRows(null);
    pollRef.current?.abort();
    try {
      if (mode === "batch") {
        const { data } = await aepCall<QueryInfo>("POST", "/data/foundation/query/queries", {
          body: { dbName: effectiveDb, sql, name: "Ferry query", description: "Submitted from Ferry" },
        });
        setQuery(data);
        setRunning(false);
        await poll(data.id);
        void loadRecent();
      } else {
        if (!effectiveDb) throw new Error("Enter the accelerated store database, e.g. prod:acceldb.accelschema");
        const { data } = await aepCall<{ queryId?: string; results?: unknown }>("POST", "/data/foundation/query/accelerated-queries", {
          body: { dbName: effectiveDb, sql },
        });
        const r = data?.results;
        setRows(Array.isArray(r) ? (r as Record<string, unknown>[]) : r && typeof r === "object" ? [r as Record<string, unknown>] : []);
        setQuery(null);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRunning(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) {
          pollRef.current?.abort();
          onClose();
        }
      }}
    >
      <DialogContent
        className="flex h-[88vh] max-w-[calc(100%-2rem)] flex-col gap-3 sm:max-w-6xl"
        onOpenAutoFocus={() => {
          if (!recent) void loadRecent();
        }}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Database className="size-4 text-primary" /> Query Service
          </DialogTitle>
          <DialogDescription>
            Runs SQL with the credentials of <strong>{env?.name ?? "the active environment"}</strong> in sandbox <code className="font-mono">{sandbox}</code>.
          </DialogDescription>
        </DialogHeader>

        <div className="grid min-h-0 flex-1 gap-3 grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_280px]">
          <div className="flex min-h-0 flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-md border p-0.5 text-xs" role="radiogroup" aria-label="Query mode">
                {(
                  [
                    ["batch", "Batch query"],
                    ["accelerated", "Accelerated store"],
                  ] as const
                ).map(([m, label]) => (
                  <button
                    key={m}
                    type="button"
                    role="radio"
                    aria-checked={mode === m}
                    onClick={() => setMode(m)}
                    className={cn("rounded px-2.5 py-1", mode === m ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <Input
                value={dbName}
                onChange={(e) => setDbName(e.target.value)}
                placeholder={mode === "batch" ? `${sandbox}:all` : `${sandbox}:acceldb.accelschema`}
                className="h-8 w-64 font-mono text-xs"
                aria-label="Database"
              />
              <Button size="sm" onClick={run} disabled={running || !sql.trim()} className="ml-auto">
                {running ? <Loader2 className="animate-spin" /> : <Play />} Run <Kbd className="bg-primary-foreground/20 text-primary-foreground">Ctrl ↵</Kbd>
              </Button>
            </div>
            <div
              className="h-44 shrink-0 overflow-hidden rounded-md border"
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                  e.preventDefault();
                  e.stopPropagation();
                  void run();
                }
              }}
            >
              <CodeEditor value={sql} onChange={setSql} language="sql" placeholder="SELECT … FROM …" />
            </div>
            <p className="flex items-start gap-1.5 text-[11px] text-muted-foreground">
              <Info className="mt-px size-3.5 shrink-0" />
              {mode === "batch"
                ? "Batch queries run asynchronously and are tracked here. The REST API does not return SELECT result rows — write results with CREATE TABLE AS SELECT / INSERT INTO, or use a PostgreSQL client for interactive results."
                : "Accelerated store queries return rows directly. They only work against accelerated store databases (Real-Time CDP reporting / Data Distiller)."}
            </p>

            <div className="min-h-0 flex-1 overflow-auto">
              {error && (
                <div className="mb-2 flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs">
                  <AlertTriangle className="mt-px size-3.5 shrink-0 text-destructive" />
                  <span className="break-words">{error}</span>
                </div>
              )}
              {query && (
                <div className="flex flex-col gap-2 rounded-md border p-3 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <StateBadge state={query.state} />
                    <span className="font-mono text-muted-foreground">{query.id}</span>
                    {!TERMINAL.has(query.state) && (
                      <Button size="xs" variant="ghost" className="ml-auto" onClick={() => pollRef.current?.abort()}>
                        Stop watching
                      </Button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-x-5 gap-y-1 text-muted-foreground">
                    {query.elapsedTime !== undefined && (
                      <span className="flex items-center gap-1">
                        <Clock className="size-3" /> {formatMs(query.elapsedTime)}
                      </span>
                    )}
                    {query.rowCount !== undefined && <span>{query.rowCount.toLocaleString()} rows</span>}
                    {query.isCTAS && <span>CTAS</span>}
                    {query.isInsertInto && <span>INSERT INTO</span>}
                    {query.created && <span>created {new Date(query.created).toLocaleString()}</span>}
                  </div>
                  {query.errors?.map((er, i) => (
                    <p key={i} className="text-destructive">
                      {er.code && <span className="font-mono">{er.code}: </span>}
                      {er.message}
                    </p>
                  ))}
                  {(query.effectiveSQL || query.request?.sql) && (
                    <pre className="max-h-40 overflow-auto rounded bg-muted/50 p-2 font-mono text-[11.5px] whitespace-pre-wrap">
                      {query.effectiveSQL || query.request?.sql}
                    </pre>
                  )}
                </div>
              )}
              {rows && <ResultsTable rows={rows} />}
              {!query && !rows && !error && (
                <p className="py-8 text-center text-xs text-muted-foreground">Run a query to see its status{mode === "accelerated" ? " and rows" : ""} here.</p>
              )}
            </div>
          </div>

          <aside className="flex min-h-0 flex-col rounded-md border">
            <div className="flex items-center justify-between border-b px-3 py-2 text-xs font-medium">
              <span className="flex items-center gap-1.5">
                <History className="size-3.5" /> Recent queries
              </span>
              <Button size="icon-xs" variant="ghost" aria-label="Refresh recent queries" onClick={() => void loadRecent()} disabled={recentLoading}>
                {recentLoading ? <Loader2 className="animate-spin" /> : <RefreshCw />}
              </Button>
            </div>
            <div className="min-h-0 flex-1 overflow-auto p-1">
              {recent?.length === 0 && <p className="p-3 text-xs text-muted-foreground">No queries yet.</p>}
              {recent?.map((q) => (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => {
                    setQuery(q);
                    setRows(null);
                    const text = q.request?.sql ?? q.sql;
                    if (text) setSql(text);
                    if (!TERMINAL.has(q.state)) void poll(q.id);
                  }}
                  className="flex w-full flex-col gap-1 rounded px-2 py-1.5 text-left hover:bg-muted"
                >
                  <span className="flex items-center gap-2">
                    <StateBadge state={q.state} />
                    <span className="text-[10px] text-muted-foreground">{q.created ? new Date(q.created).toLocaleString() : ""}</span>
                  </span>
                  <span className="line-clamp-2 font-mono text-[11px] text-foreground/80">{q.request?.sql ?? q.sql ?? q.id}</span>
                </button>
              ))}
            </div>
          </aside>
        </div>
      </DialogContent>
    </Dialog>
  );
}
