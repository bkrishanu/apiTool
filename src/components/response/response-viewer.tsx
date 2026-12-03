"use client";

import * as React from "react";
import { AlertTriangle, Check, Copy, Download, Info, Loader2, Radio, Search, Send, Square, WrapText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Kbd } from "@/components/ui/kbd";
import { CodeEditor } from "@/components/common/code-editor";
import { cancelTab } from "@/lib/execute";
import { base64ToBytes, bodyKind, decodeBody, formatBytes, formatMs, prettyJson, statusTone } from "@/lib/response";
import type { ExecResult, HeaderList } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useRuntime } from "@/store/runtime";

const TONE: Record<ReturnType<typeof statusTone>, string> = {
  success: "text-success bg-success/10",
  redirect: "text-method-put bg-method-put/10",
  client: "text-warning bg-warning/12",
  server: "text-destructive bg-destructive/10",
  info: "text-muted-foreground bg-muted",
};

function HeadersTable({ headers, filter }: { headers: HeaderList; filter?: string }) {
  const f = filter?.toLowerCase() ?? "";
  const rows = f ? headers.filter(([k, v]) => k.toLowerCase().includes(f) || v.toLowerCase().includes(f)) : headers;
  if (!rows.length) return <p className="py-6 text-center text-xs text-muted-foreground">No headers.</p>;
  return (
    <div className="overflow-hidden rounded-md border">
      <table className="w-full table-fixed border-collapse text-[12.5px]">
        <colgroup>
          <col className="w-[34%]" />
          <col />
        </colgroup>
        <tbody>
          {rows.map(([k, v], i) => (
            <tr key={`${k}-${i}`} className="border-b last:border-b-0 hover:bg-muted/30">
              <td className="px-2.5 py-1.5 align-top font-mono font-medium break-all">{k}</td>
              <td className="border-l px-2.5 py-1.5 font-mono break-all text-foreground/85">{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = React.useState(false);
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={label}
          onClick={async () => {
            await navigator.clipboard.writeText(text);
            setDone(true);
            setTimeout(() => setDone(false), 1200);
          }}
        >
          {done ? <Check /> : <Copy />}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

function download(result: ExecResult) {
  const bytes = base64ToBytes(result.body);
  const type = result.contentType || "application/octet-stream";
  const ext = /json/.test(type) ? "json" : /xml/.test(type) ? "xml" : /html/.test(type) ? "html" : /^text\//.test(type) ? "txt" : "bin";
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `response-${result.status}.${ext}`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function BodyView({ result }: { result: ExecResult }) {
  const text = React.useMemo(() => decodeBody(result.body), [result.body]);
  const kind = bodyKind(result.contentType, text);
  const [view, setView] = React.useState<"pretty" | "raw" | "preview">(kind === "image" || kind === "pdf" ? "preview" : "pretty");
  const [wrap, setWrap] = React.useState(true);
  const pretty = React.useMemo(() => (kind === "json" ? prettyJson(text) : text), [kind, text]);
  const previewable = kind === "html" || kind === "image" || kind === "pdf";
  const dataUrl = React.useMemo(
    () => (kind === "image" || kind === "pdf" ? `data:${result.contentType.split(";")[0]};base64,${result.body}` : ""),
    [kind, result.body, result.contentType],
  );

  if (result.size === 0) return <p className="py-10 text-center text-xs text-muted-foreground">The response has no body.</p>;

  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="flex items-center gap-2">
        <div className="inline-flex rounded-md border p-0.5 text-xs">
          {(["pretty", "raw", ...(previewable ? (["preview"] as const) : [])] as const).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setView(v)}
              className={cn(
                "rounded px-2 py-0.5 capitalize",
                view === v ? "bg-muted font-medium text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {v}
            </button>
          ))}
        </div>
        <span className="font-mono text-[11px] uppercase text-muted-foreground">{kind}</span>
        <div className="ml-auto flex items-center gap-0.5">
          <span className="mr-1 hidden items-center gap-1 text-[11px] text-muted-foreground md:flex">
            <Search className="size-3" /> <Kbd>Ctrl F</Kbd> in body
          </span>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button size="icon-xs" variant={wrap ? "secondary" : "ghost"} aria-label="Wrap lines" onClick={() => setWrap((w) => !w)}>
                <WrapText />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Wrap lines</TooltipContent>
          </Tooltip>
          <CopyButton text={view === "pretty" ? pretty : text} label="Copy body" />
          <Tooltip>
            <TooltipTrigger asChild>
              <Button size="icon-xs" variant="ghost" aria-label="Download body" onClick={() => download(result)}>
                <Download />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Download</TooltipContent>
          </Tooltip>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-hidden rounded-md border">
        {view === "preview" ? (
          kind === "html" ? (
            <iframe title="Response preview" sandbox="" srcDoc={text} className="h-full w-full bg-white" />
          ) : kind === "image" ? (
            <div className="flex h-full items-center justify-center overflow-auto bg-[repeating-conic-gradient(var(--muted)_0_25%,transparent_0_50%)] bg-[length:16px_16px] p-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={dataUrl} alt="Response" className="max-h-full max-w-full" />
            </div>
          ) : (
            <iframe title="PDF preview" src={dataUrl} className="h-full w-full" />
          )
        ) : kind === "binary" ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-xs text-muted-foreground">
            Binary response ({formatBytes(result.size)}).
            <Button size="sm" variant="outline" onClick={() => download(result)}>
              <Download /> Download
            </Button>
          </div>
        ) : (
          <CodeEditor
            key={`${view}-${wrap}`}
            value={view === "pretty" ? pretty : text}
            readOnly
            language={view === "pretty" ? (kind === "json" ? "json" : kind === "xml" ? "xml" : kind === "html" ? "html" : "text") : "text"}
            wrap={wrap}
          />
        )}
      </div>
    </div>
  );
}

function SentRequestView({ result }: { result: ExecResult }) {
  const { sent } = result;
  return (
    <div className="flex flex-col gap-4">
      <section className="flex flex-col gap-1.5">
        <h3 className="text-xs font-medium text-muted-foreground">Request URL</h3>
        <div className="flex items-start gap-2 rounded-md border bg-muted/20 px-2.5 py-2 font-mono text-[12.5px]">
          <span className="font-semibold">{sent.method}</span>
          <span className="min-w-0 flex-1 break-all">{sent.url}</span>
          <CopyButton text={sent.url} label="Copy URL" />
        </div>
        {result.redirects && result.redirects.length > 0 && (
          <p className="text-[11px] text-muted-foreground">
            Followed {result.redirects.length} redirect{result.redirects.length > 1 ? "s" : ""} → <span className="font-mono">{result.finalUrl}</span>
          </p>
        )}
      </section>
      <section className="flex flex-col gap-1.5">
        <h3 className="text-xs font-medium text-muted-foreground">
          Request headers sent {result.via === "proxy" ? "(exactly as sent by the Ferry proxy)" : "(browser may add more, e.g. User-Agent, Origin)"}
        </h3>
        <HeadersTable headers={sent.headers} />
      </section>
      {sent.bodyPreview !== undefined && (
        <section className="flex flex-col gap-1.5">
          <h3 className="text-xs font-medium text-muted-foreground">Request body</h3>
          <pre className="max-h-80 overflow-auto rounded-md border bg-muted/20 p-2.5 font-mono text-[12px] whitespace-pre-wrap break-all">
            {sent.bodyPreview}
          </pre>
        </section>
      )}
    </div>
  );
}

export function ResponseViewer({ tabId }: { tabId: string }) {
  const state = useRuntime((s) => s.responses[tabId]);
  const [tab, setTab] = React.useState("body");
  const [headerFilter, setHeaderFilter] = React.useState("");
  const result = state?.result;

  if (state?.loading && !result) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
        <Loader2 className="size-6 animate-spin text-primary" />
        {state.phase ?? "Sending…"}
        <Button size="sm" variant="outline" onClick={() => cancelTab(tabId)}>
          <Square className="size-3 fill-current" /> Cancel
        </Button>
      </div>
    );
  }

  if (state?.error) {
    return (
      <div className="flex h-full items-start justify-center overflow-auto p-6">
        <div className="w-full max-w-xl rounded-lg border border-destructive/30 bg-destructive/5 p-4">
          <div className="flex items-center gap-2 font-medium text-destructive">
            <AlertTriangle className="size-4" /> {state.error.title}
          </div>
          <p className="mt-1.5 text-[13px] text-foreground/80">{state.error.message}</p>
          {!!state.notes?.length && (
            <ul className="mt-2 list-disc pl-5 text-xs text-muted-foreground">
              {state.notes.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
          )}
        </div>
      </div>
    );
  }

  if (!result) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <div className="rounded-full bg-primary/10 p-3 text-primary">
          <Send className="size-5" />
        </div>
        <div className="text-sm font-medium">No response yet</div>
        <p className="max-w-xs text-xs text-muted-foreground">
          Press <strong>Send</strong> or <Kbd>Ctrl</Kbd> <Kbd>Enter</Kbd> to make the request. The response body, headers and the exact request that was sent
          will show up here.
        </p>
      </div>
    );
  }

  const tone = statusTone(result.status);
  return (
    <div className="relative flex h-full min-h-0 flex-col">
      {state?.loading && (
        <div className="absolute inset-0 z-10 flex items-center justify-center gap-2 bg-background/60 text-sm text-muted-foreground backdrop-blur-[1px]">
          <Loader2 className="size-4 animate-spin text-primary" /> {state.phase ?? "Sending…"}
        </div>
      )}
      <Tabs value={tab} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col gap-0">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-4">
          <TabsList variant="line" className="h-9 gap-3">
            <TabsTrigger value="body" className="flex-none px-0.5 text-xs">
              Body
            </TabsTrigger>
            <TabsTrigger value="headers" className="flex-none px-0.5 text-xs">
              Headers <span className="ml-1 text-[10px] text-muted-foreground tabular-nums">{result.headers.length}</span>
            </TabsTrigger>
            <TabsTrigger value="request" className="flex-none px-0.5 text-xs">
              Request
            </TabsTrigger>
          </TabsList>
          <div className="ml-auto flex items-center gap-3 text-xs tabular-nums">
            <span className={cn("rounded px-1.5 py-0.5 font-mono font-semibold", TONE[tone])}>
              {result.status} {result.statusText}
            </span>
            <span className="text-muted-foreground">
              <span className="text-foreground">{formatMs(result.timeMs)}</span>
            </span>
            <span className="text-muted-foreground">
              <span className="text-foreground">{formatBytes(result.size)}</span>
            </span>
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="hidden items-center gap-1 text-muted-foreground sm:flex">
                  <Radio className="size-3" /> {result.via}
                </span>
              </TooltipTrigger>
              <TooltipContent>{result.via === "proxy" ? "Sent through the Ferry server proxy" : "Sent directly from the browser"}</TooltipContent>
            </Tooltip>
          </div>
        </div>
        {!!state?.notes?.length && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b bg-muted/30 px-4 py-1.5 text-[11px] text-muted-foreground">
            <Info className="size-3.5" />
            {state.notes.map((n, i) => (
              <span key={i}>{n}</span>
            ))}
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-auto px-4 py-3">
          <TabsContent value="body" className="mt-0 h-full">
            <BodyView key={result.at} result={result} />
          </TabsContent>
          <TabsContent value="headers" className="mt-0 flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <input
                value={headerFilter}
                onChange={(e) => setHeaderFilter(e.target.value)}
                placeholder="Filter headers"
                className="h-7 w-56 rounded-md border bg-transparent px-2 text-xs outline-none focus-visible:border-ring"
              />
              <div className="ml-auto">
                <CopyButton text={result.headers.map(([k, v]) => `${k}: ${v}`).join("\n")} label="Copy headers" />
              </div>
            </div>
            <HeadersTable headers={result.headers} filter={headerFilter} />
            {result.via === "direct" && (
              <p className="text-[11px] text-muted-foreground">In direct mode the browser only exposes headers the server allows via CORS.</p>
            )}
          </TabsContent>
          <TabsContent value="request" className="mt-0">
            <SentRequestView result={result} />
          </TabsContent>
        </div>
      </Tabs>
    </div>
  );
}
