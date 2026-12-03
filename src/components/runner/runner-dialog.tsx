"use client";

import * as React from "react";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, ChevronRight, Download, FileSpreadsheet, Loader2, Play, Square, X, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { MethodBadge } from "@/components/common/method-badge";
import { parseDataFile } from "@/lib/csv";
import { downloadJson, slugify } from "@/lib/download";
import { executeRequest } from "@/lib/execute";
import { decodeBody, formatBytes, formatMs, prettyJson } from "@/lib/response";
import { findItem, flattenRequests } from "@/lib/tree";
import type { TransportError } from "@/lib/transport";
import type { RequestItem } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useRuntime } from "@/store/runtime";
import { useWorkspace } from "@/store/workspace";

interface StepResult {
  key: string;
  iteration: number;
  request: RequestItem;
  path: string[];
  status?: number;
  statusText?: string;
  timeMs?: number;
  size?: number;
  error?: string;
  notes: string[];
  body?: string;
  passed: boolean;
}

export function RunnerDialog({ collectionId, folderId, onClose }: { collectionId: string; folderId?: string; onClose: () => void }) {
  const userCol = useWorkspace((s) => s.collections.find((c) => c.id === collectionId));
  const aepCol = useRuntime((s) => s.aepCollections[collectionId]);
  const env = useWorkspace((s) => s.environments.find((e) => e.id === s.activeEnvironmentId));
  const collection = userCol ?? aepCol;
  const folder = folderId && collection ? findItem(collection.items, folderId) : undefined;
  const scopeItems = React.useMemo(() => (folder?.kind === "folder" ? folder.items : (collection?.items ?? [])), [folder, collection]);
  const all = React.useMemo(() => flattenRequests(scopeItems), [scopeItems]);

  const [selected, setSelected] = React.useState<Set<string>>(() => new Set(all.map((r) => r.request.id)));
  const [iterations, setIterations] = React.useState(1);
  const [delay, setDelay] = React.useState(0);
  const [stopOnFail, setStopOnFail] = React.useState(false);
  const [data, setData] = React.useState<{ name: string; rows: Record<string, string>[] } | null>(null);
  const [results, setResults] = React.useState<StepResult[]>([]);
  const [running, setRunning] = React.useState(false);
  const [progress, setProgress] = React.useState({ done: 0, total: 0 });
  const [expanded, setExpanded] = React.useState<string | null>(null);
  const abortRef = React.useRef<AbortController | null>(null);
  const fileRef = React.useRef<HTMLInputElement>(null);

  if (!collection) return null;
  const title = folder ? `${collection.name} / ${folder.name}` : collection.name;
  const runIterations = data ? data.rows.length : iterations;
  const chosen = all.filter((r) => selected.has(r.request.id));

  const run = async () => {
    if (!chosen.length) return;
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const environmentId = useWorkspace.getState().activeEnvironmentId;
    setRunning(true);
    setResults([]);
    setExpanded(null);
    setProgress({ done: 0, total: chosen.length * runIterations });
    let failedStop = false;
    outer: for (let it = 0; it < runIterations; it++) {
      for (const { request, path } of chosen) {
        if (ctrl.signal.aborted) break outer;
        const key = `${it}-${request.id}`;
        let step: StepResult;
        try {
          const { result, notes } = await executeRequest({
            draft: request,
            origin: { collectionId: collection.id, requestId: request.id },
            environmentId,
            dataVars: data?.rows[it],
            signal: ctrl.signal,
            record: false,
          });
          const text = decodeBody(result.body);
          step = {
            key,
            iteration: it + 1,
            request,
            path,
            status: result.status,
            statusText: result.statusText,
            timeMs: result.timeMs,
            size: result.size,
            notes,
            body: text.length > 20_000 ? `${text.slice(0, 20_000)}\n…` : text,
            passed: result.status < 400,
          };
        } catch (e) {
          const err = e as TransportError & { notes?: string[] };
          if (err.title === "Request cancelled") break outer;
          step = { key, iteration: it + 1, request, path, error: `${err.title}: ${err.message}`, notes: err.notes ?? [], passed: false };
        }
        setResults((r) => [...r, step]);
        setProgress((p) => ({ ...p, done: p.done + 1 }));
        if (!step.passed && stopOnFail) {
          failedStop = true;
          break outer;
        }
        if (delay > 0) await new Promise((r) => setTimeout(r, delay));
      }
    }
    setRunning(false);
    abortRef.current = null;
    if (ctrl.signal.aborted) toast("Run cancelled");
    else if (failedStop) toast.error("Run stopped at the first failure");
  };

  const passed = results.filter((r) => r.passed).length;
  const failed = results.length - passed;
  const totalTime = results.reduce((s, r) => s + (r.timeMs ?? 0), 0);

  const loadData = async (file: File) => {
    try {
      const rows = parseDataFile(await file.text(), file.name);
      if (!rows.length) throw new Error("The file has no data rows.");
      setData({ name: file.name, rows });
      toast.success(`${rows.length} iterations from ${file.name}`);
    } catch (e) {
      toast.error("Could not read the data file", { description: (e as Error).message });
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) {
          abortRef.current?.abort();
          onClose();
        }
      }}
    >
      <DialogContent className="flex h-[88vh] max-w-[calc(100%-2rem)] flex-col gap-3 sm:max-w-6xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Play className="size-4 text-primary" /> Run · {title}
          </DialogTitle>
          <DialogDescription>
            Runs the selected requests in order using <strong>{env?.name ?? "no environment"}</strong>. Captures and tokens update the environment as the run
            goes, so later requests can use earlier results.
          </DialogDescription>
        </DialogHeader>

        <div className="grid min-h-0 flex-1 gap-3 grid-cols-[minmax(0,1fr)] lg:grid-cols-[340px_minmax(0,1fr)]">
          {/* configuration */}
          <aside className="flex min-h-0 flex-col gap-3 overflow-auto rounded-md border p-3">
            <div className="flex items-center justify-between">
              <Label className="text-xs">
                Requests ({chosen.length}/{all.length})
              </Label>
              <div className="flex gap-1">
                <Button size="xs" variant="ghost" onClick={() => setSelected(new Set(all.map((r) => r.request.id)))} disabled={running}>
                  All
                </Button>
                <Button size="xs" variant="ghost" onClick={() => setSelected(new Set())} disabled={running}>
                  None
                </Button>
              </div>
            </div>
            <div className="max-h-72 min-h-24 overflow-auto rounded border">
              {all.length === 0 && <p className="p-3 text-xs text-muted-foreground">No requests here.</p>}
              {all.map(({ request, path }) => (
                <label key={request.id} className="flex cursor-pointer items-center gap-2 border-b px-2 py-1 text-xs last:border-b-0 hover:bg-muted/50">
                  <Checkbox
                    checked={selected.has(request.id)}
                    disabled={running}
                    onCheckedChange={(v) =>
                      setSelected((s) => {
                        const n = new Set(s);
                        if (v) n.add(request.id);
                        else n.delete(request.id);
                        return n;
                      })
                    }
                  />
                  <MethodBadge method={request.method} short className="w-9 shrink-0" />
                  <span className="min-w-0 flex-1 truncate" title={[...path, request.name].join(" / ")}>
                    {request.name}
                  </span>
                </label>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1">
                <Label htmlFor="iterations" className="text-xs">
                  Iterations
                </Label>
                <Input
                  id="iterations"
                  type="number"
                  min={1}
                  max={1000}
                  value={runIterations}
                  disabled={!!data || running}
                  onChange={(e) => setIterations(Math.min(1000, Math.max(1, Number(e.target.value) || 1)))}
                  className="h-8"
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="delay" className="text-xs">
                  Delay (ms)
                </Label>
                <Input
                  id="delay"
                  type="number"
                  min={0}
                  max={60000}
                  value={delay}
                  disabled={running}
                  onChange={(e) => setDelay(Math.min(60000, Math.max(0, Number(e.target.value) || 0)))}
                  className="h-8"
                />
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label className="text-xs">Data file (CSV or JSON array)</Label>
              <input
                ref={fileRef}
                type="file"
                accept=".csv,.json,text/csv,application/json"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void loadData(f);
                  e.target.value = "";
                }}
              />
              {data ? (
                <div className="flex items-center gap-2 rounded border bg-muted/30 px-2 py-1.5 text-xs">
                  <FileSpreadsheet className="size-3.5 text-primary" />
                  <span className="min-w-0 flex-1 truncate">
                    {data.name} · {data.rows.length} rows · {Object.keys(data.rows[0] ?? {}).join(", ")}
                  </span>
                  <Button size="icon-xs" variant="ghost" aria-label="Remove data file" onClick={() => setData(null)} disabled={running}>
                    <X />
                  </Button>
                </div>
              ) : (
                <Button size="sm" variant="outline" onClick={() => fileRef.current?.click()} disabled={running}>
                  <FileSpreadsheet /> Choose data file
                </Button>
              )}
              <p className="text-[11px] text-muted-foreground">
                Each row is one iteration; its columns are available as <code className="font-mono">{"{{column}}"}</code> and override every other variable.
              </p>
            </div>

            <label className="flex items-center justify-between gap-2 text-xs">
              Stop on first failure
              <Switch checked={stopOnFail} onCheckedChange={setStopOnFail} disabled={running} />
            </label>

            <div className="mt-auto flex gap-2">
              {running ? (
                <Button className="flex-1" variant="outline" onClick={() => abortRef.current?.abort()}>
                  <Square className="size-3 fill-current" /> Stop
                </Button>
              ) : (
                <Button className="flex-1" onClick={() => void run()} disabled={!chosen.length}>
                  <Play /> Run {chosen.length * runIterations} request{chosen.length * runIterations === 1 ? "" : "s"}
                </Button>
              )}
            </div>
          </aside>

          {/* results */}
          <section className="flex min-h-0 flex-col rounded-md border">
            <div className="flex flex-wrap items-center gap-3 border-b px-3 py-2 text-xs">
              <span className="font-medium">Results</span>
              {results.length > 0 && (
                <>
                  <span className="flex items-center gap-1 text-success">
                    <CheckCircle2 className="size-3.5" /> {passed} passed
                  </span>
                  <span className={cn("flex items-center gap-1", failed ? "text-destructive" : "text-muted-foreground")}>
                    <XCircle className="size-3.5" /> {failed} failed
                  </span>
                  <span className="text-muted-foreground">{formatMs(totalTime)} total</span>
                </>
              )}
              {running && (
                <span className="flex items-center gap-1.5 text-muted-foreground">
                  <Loader2 className="size-3.5 animate-spin" /> {progress.done}/{progress.total}
                </span>
              )}
              {results.length > 0 && !running && (
                <Button
                  size="xs"
                  variant="ghost"
                  className="ml-auto"
                  onClick={() =>
                    downloadJson(
                      {
                        collection: collection.name,
                        environment: env?.name ?? null,
                        ranAt: new Date().toISOString(),
                        summary: { passed, failed, totalTimeMs: Math.round(totalTime) },
                        results: results.map((r) => ({
                          iteration: r.iteration,
                          name: r.request.name,
                          method: r.request.method,
                          status: r.status,
                          timeMs: r.timeMs && Math.round(r.timeMs),
                          passed: r.passed,
                          error: r.error,
                        })),
                      },
                      `run-${slugify(collection.name)}-${Date.now()}.json`,
                    )
                  }
                >
                  <Download /> Export
                </Button>
              )}
            </div>
            {progress.total > 0 && (
              <div className="h-1 bg-muted">
                <div
                  className={cn("h-full transition-all", failed ? "bg-destructive" : "bg-primary")}
                  style={{ width: `${(progress.done / progress.total) * 100}%` }}
                />
              </div>
            )}
            <div className="min-h-0 flex-1 overflow-auto">
              {results.length === 0 && !running && <p className="py-10 text-center text-xs text-muted-foreground">Choose requests and press Run.</p>}
              {results.map((r) => {
                const open = expanded === r.key;
                return (
                  <div key={r.key} className="border-b last:border-b-0">
                    <button
                      type="button"
                      onClick={() => setExpanded(open ? null : r.key)}
                      className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs hover:bg-muted/40"
                    >
                      <ChevronRight className={cn("size-3.5 shrink-0 text-muted-foreground transition-transform", open && "rotate-90")} />
                      {r.passed ? <CheckCircle2 className="size-3.5 shrink-0 text-success" /> : <XCircle className="size-3.5 shrink-0 text-destructive" />}
                      {runIterations > 1 && <span className="w-8 shrink-0 text-muted-foreground tabular-nums">#{r.iteration}</span>}
                      <MethodBadge method={r.request.method} short className="w-9 shrink-0" />
                      <span className="min-w-0 flex-1 truncate">{r.request.name}</span>
                      {r.status !== undefined ? (
                        <span className={cn("font-mono font-semibold tabular-nums", r.passed ? "text-success" : "text-destructive")}>{r.status}</span>
                      ) : (
                        <span className="text-destructive">error</span>
                      )}
                      <span className="w-16 text-right text-muted-foreground tabular-nums">{r.timeMs !== undefined ? formatMs(r.timeMs) : ""}</span>
                      <span className="w-16 text-right text-muted-foreground tabular-nums">{r.size !== undefined ? formatBytes(r.size) : ""}</span>
                    </button>
                    {open && (
                      <div className="flex flex-col gap-2 bg-muted/20 px-3 py-2 text-xs">
                        {r.error && (
                          <p className="flex items-start gap-1.5 text-destructive">
                            <AlertTriangle className="mt-px size-3.5 shrink-0" /> {r.error}
                          </p>
                        )}
                        {r.notes.length > 0 && (
                          <ul className="list-disc pl-5 text-muted-foreground">
                            {r.notes.map((n, i) => (
                              <li key={i}>{n}</li>
                            ))}
                          </ul>
                        )}
                        {r.body !== undefined && (
                          <pre className="max-h-64 overflow-auto rounded border bg-background p-2 font-mono text-[11.5px] whitespace-pre-wrap break-all">
                            {prettyJson(r.body) || "(empty body)"}
                          </pre>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
