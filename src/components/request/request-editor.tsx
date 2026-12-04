"use client";

import * as React from "react";
import { toast } from "sonner";
import { BookOpen, Check, ChevronDown, ChevronRight, Code2, Copy, ExternalLink, GitFork, Lock, RotateCcw, Save, Terminal } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { KeyValueTable } from "@/components/common/kv-table";
import { Markdown } from "@/components/common/markdown";
import { UrlBar } from "./url-bar";
import { AuthEditor } from "./auth-editor";
import { BodyEditor } from "./body-editor";
import { CapturesEditor } from "./captures-editor";
import { useVarMap } from "@/hooks/use-vars";
import { parseCurl } from "@/lib/curl";
import { toCurl } from "@/lib/curl";
import { cancelTab, prepareForDisplay, requestContext, sendTab } from "@/lib/execute";
import { COMMON_HEADERS } from "@/lib/header-names";
import { resolveEffectiveAuth } from "@/lib/prepare";
import type { HeaderOverride, KeyValue, OpenTab, RequestItem } from "@/lib/types";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { paramsFromUrl, syncPathVariables, urlWithParams } from "@/lib/url";
import { cn } from "@/lib/utils";
import { useRuntime } from "@/store/runtime";
import { useWorkspace } from "@/store/workspace";
import { useDialogs } from "@/components/dialogs/dialog-host";

function Count({ n }: { n: number }) {
  if (!n) return null;
  return <span className="ml-1 rounded-full bg-primary/12 px-1.5 text-[10px] font-semibold text-primary tabular-nums">{n}</span>;
}

export function RequestEditor({ tab }: { tab: OpenTab }) {
  const updateDraft = useWorkspace((s) => s.updateDraft);
  const saveTab = useWorkspace((s) => s.saveTab);
  const collections = useWorkspace((s) => s.collections);
  const aepCollections = useRuntime((s) => s.aepCollections);
  const loading = useRuntime((s) => !!s.responses[tab.id]?.loading);
  const dialogs = useDialogs();
  const draft = tab.draft;
  const vars = useVarMap(tab.origin?.collectionId);
  const [section, setSection] = React.useState("params");
  const [showInherited, setShowInherited] = React.useState(() => Object.keys(tab.draft.headerOverrides ?? {}).length > 0);

  const collection = collections.find((c) => c.id === tab.origin?.collectionId) ?? (tab.origin ? aepCollections[tab.origin.collectionId] : undefined);
  // a tab restored from a library collection needs its template loaded so it can be edited and saved
  const loadAepCollection = useRuntime((s) => s.loadAepCollection);
  const originId = tab.origin?.collectionId;
  React.useEffect(() => {
    if (originId && !collection) void loadAepCollection(originId);
  }, [originId, collection, loadAepCollection]);
  const { ancestors } = React.useMemo(() => requestContext(tab.origin), [tab.origin, collection]); // eslint-disable-line react-hooks/exhaustive-deps
  const effective = React.useMemo(() => resolveEffectiveAuth({ ...draft, auth: { type: "inherit" } }, ancestors, collection), [draft, ancestors, collection]);

  const update = (fn: (d: RequestItem) => RequestItem) => updateDraft(tab.id, fn);

  const setUrl = (url: string) => {
    const trimmed = url.trimStart();
    if (/^curl(\.exe)?\s/i.test(trimmed) && trimmed.length > 8) {
      try {
        const parsed = parseCurl(trimmed);
        update((d) => ({ ...parsed, id: d.id, name: d.name }));
        toast.success("Imported the cURL command");
        return;
      } catch {
        /* fall through: keep as typed */
      }
    }
    update((d) => ({ ...d, url, params: paramsFromUrl(url, d.params), pathVariables: syncPathVariables(url, d.pathVariables) }));
  };

  const readOnlyOrigin = !!collection?.readOnly;
  const breadcrumb = [collection?.name, ...ancestors.map((a) => a.name)].filter(Boolean) as string[];

  const doSave = () => {
    if (!saveTab(tab.id)) dialogs.saveAs(tab.id);
    else toast.success("Saved");
  };

  const copyCurl = async (mode: "resolved" | "placeholders" | "masked") => {
    const prepared = prepareForDisplay(draft, tab.origin, mode);
    await navigator.clipboard.writeText(toCurl(prepared));
    toast.success(
      mode === "resolved"
        ? "cURL copied (variables resolved)"
        : mode === "masked"
          ? "cURL copied (secrets kept as {{variables}})"
          : "cURL copied with {{variables}}",
    );
  };

  const headerCount = draft.headers.filter((h) => h.enabled && h.key).length;
  const paramCount = draft.params.filter((p) => p.enabled && p.key).length + draft.pathVariables.length;
  const inheritedHeaders = (collection?.headers ?? []).filter((h) => h.enabled && h.key);
  const overrides = draft.headerOverrides ?? {};
  const changedInherited = inheritedHeaders.filter((h) => overrides[h.key.toLowerCase()]).length;
  // inherited headers as editable rows: the value / checkbox show this request's override, if any
  const inheritedRows: KeyValue[] = inheritedHeaders.map((h) => {
    const o = overrides[h.key.toLowerCase()];
    return {
      id: h.id,
      key: h.key,
      value: o?.value ?? h.value,
      enabled: !o?.disabled,
      description: o ? (o.disabled ? "Not sent with this request" : "Changed for this request") : "Collection value",
    };
  });
  const setInheritedRows = (rows: KeyValue[]) =>
    update((d) => {
      const next: Record<string, HeaderOverride> = {};
      for (const row of rows) {
        const h = inheritedHeaders.find((x) => x.id === row.id);
        if (!h) continue;
        const o: HeaderOverride = {};
        if (row.value !== h.value) o.value = row.value;
        if (!row.enabled) o.disabled = true;
        if (o.value !== undefined || o.disabled) next[h.key.toLowerCase()] = o;
      }
      const out = { ...d };
      if (Object.keys(next).length) out.headerOverrides = next;
      else delete out.headerOverrides;
      return out;
    });
  const resetInherited = (key?: string) =>
    update((d) => {
      const out = { ...d };
      if (key) {
        const next = { ...(d.headerOverrides ?? {}) };
        delete next[key.toLowerCase()];
        if (Object.keys(next).length) out.headerOverrides = next;
        else delete out.headerOverrides;
      } else delete out.headerOverrides;
      return out;
    });

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* title row */}
      <div className="flex min-h-10 flex-wrap items-center gap-2 px-4 pt-3 pb-2">
        <div className="flex min-w-0 flex-1 items-center gap-1 text-sm">
          {breadcrumb.map((b, i) => (
            <span key={i} className="hidden items-center gap-1 md:flex">
              <span className="max-w-48 truncate text-muted-foreground">{b}</span>
              <ChevronRight className="size-3.5 shrink-0 text-muted-foreground/60" />
            </span>
          ))}
          <input
            value={draft.name}
            onChange={(e) => update((d) => ({ ...d, name: e.target.value }))}
            aria-label="Request name"
            className="min-w-24 flex-1 truncate rounded px-1 py-0.5 font-medium outline-none hover:bg-muted/60 focus:bg-muted/60"
          />
          {readOnlyOrigin && (
            <Badge variant="secondary" className="hidden shrink-0 gap-1 text-[10px] sm:inline-flex">
              <Lock className="size-3" /> Template
            </Badge>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <Button size="sm" variant="ghost" onClick={() => dialogs.codeSnippet(tab.id)} aria-label="Code snippet">
            <Code2 /> <span className="hidden sm:inline">Code</span>
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="ghost">
                <Terminal /> <span className="hidden sm:inline">cURL</span> <ChevronDown className="size-3" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuLabel className="text-xs">Copy as cURL</DropdownMenuLabel>
              <DropdownMenuItem onClick={() => copyCurl("resolved")}>
                <Copy /> With values resolved
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => copyCurl("masked")}>
                <Lock /> Resolved, secrets as {"{{vars}}"}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => copyCurl("placeholders")}>
                <Copy /> Keep all {"{{variables}}"}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => dialogs.importCurl()}>
                <Terminal /> Import from cURL…
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {readOnlyOrigin ? (
            <Button size="sm" variant="outline" onClick={() => dialogs.saveAs(tab.id)}>
              <GitFork /> <span className="hidden sm:inline">Save copy…</span>
            </Button>
          ) : (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  size="sm"
                  variant={tab.dirty ? "default" : "ghost"}
                  onClick={doSave}
                  data-dirty={tab.dirty || undefined}
                  aria-label={tab.dirty ? "Save" : "Saved"}
                  className={cn("relative", !tab.dirty && "text-muted-foreground")}
                >
                  {tab.dirty ? <Save /> : <Check className="text-success" />}
                  <span className="hidden sm:inline">{tab.dirty ? "Save" : "Saved"}</span>
                  {tab.dirty && <span aria-hidden className="absolute -top-1 -right-1 size-2.5 rounded-full border-2 border-background bg-warning" />}
                </Button>
              </TooltipTrigger>
              <TooltipContent>{tab.dirty ? "You have unsaved changes · Ctrl+S" : "All changes saved"}</TooltipContent>
            </Tooltip>
          )}
        </div>
      </div>

      <div className="px-4">
        <UrlBar
          method={draft.method}
          url={draft.url}
          vars={vars}
          loading={loading}
          onMethod={(method) => update((d) => ({ ...d, method }))}
          onUrl={setUrl}
          onSend={() => void sendTab(tab.id)}
          onCancel={() => cancelTab(tab.id)}
        />
      </div>

      <Tabs value={section} onValueChange={setSection} className="mt-2 flex min-h-0 flex-1 flex-col gap-0">
        <div className="overflow-x-auto border-b px-4 [scrollbar-width:none]">
          <TabsList variant="line" className="h-9 gap-3">
            <TabsTrigger value="params" className="flex-none px-0.5 text-xs">
              Params <Count n={paramCount} />
            </TabsTrigger>
            <TabsTrigger value="auth" className="flex-none px-0.5 text-xs">
              Authorization
              {draft.auth.type !== "inherit" && draft.auth.type !== "none" && <span className="ml-1 size-1.5 rounded-full bg-primary" />}
            </TabsTrigger>
            <TabsTrigger value="headers" className="flex-none px-0.5 text-xs">
              Headers <Count n={headerCount} />
            </TabsTrigger>
            <TabsTrigger value="body" className="flex-none px-0.5 text-xs">
              Body {draft.body.mode !== "none" && <span className="ml-1 size-1.5 rounded-full bg-primary" />}
            </TabsTrigger>
            <TabsTrigger value="capture" className="flex-none px-0.5 text-xs">
              Capture <Count n={draft.captures.filter((c) => c.enabled).length} />
            </TabsTrigger>
            <TabsTrigger value="docs" className="flex-none px-0.5 text-xs">
              Docs
            </TabsTrigger>
          </TabsList>
        </div>

        <div className="min-h-0 flex-1 overflow-auto px-4 py-3">
          <TabsContent value="params" className="mt-0 flex flex-col gap-4">
            <section className="flex flex-col gap-1.5">
              <h3 className="text-xs font-medium text-muted-foreground">Query parameters</h3>
              <KeyValueTable
                columnsId="params"
                rows={draft.params}
                vars={vars}
                descriptions={draft.params.some((p) => p.description)}
                onChange={(params) => update((d) => ({ ...d, params, url: urlWithParams(d.url, params) }))}
              />
            </section>
            {draft.pathVariables.length > 0 && (
              <section className="flex flex-col gap-1.5">
                <h3 className="text-xs font-medium text-muted-foreground">
                  Path variables{" "}
                  <span className="font-normal">
                    — from <code className="font-mono">:name</code> segments in the URL
                  </span>
                </h3>
                <KeyValueTable
                  fixedKeys
                  columnsId="params"
                  rows={draft.pathVariables}
                  vars={vars}
                  descriptions={draft.pathVariables.some((p) => p.description)}
                  onChange={(pathVariables) => update((d) => ({ ...d, pathVariables }))}
                />
                <EmptyPathVariablesHint names={draft.pathVariables.filter((p) => !p.value.trim()).map((p) => p.key)} />
              </section>
            )}
          </TabsContent>

          <TabsContent value="auth" className="mt-0">
            <AuthEditor
              auth={draft.auth}
              onChange={(auth) => update((d) => ({ ...d, auth }))}
              vars={vars}
              collection={collection}
              inheritedFrom={effective}
              onOpenSource={
                tab.origin
                  ? () =>
                      effective.level === "folder" && effective.folderId
                        ? dialogs.folder(tab.origin!.collectionId, effective.folderId)
                        : dialogs.collection(tab.origin!.collectionId)
                  : undefined
              }
            />
          </TabsContent>

          <TabsContent value="headers" className="mt-0 flex flex-col gap-3">
            {inheritedHeaders.length > 0 && (
              <div className="rounded-md border bg-muted/20">
                <button
                  type="button"
                  onClick={() => setShowInherited((v) => !v)}
                  className="flex w-full items-center gap-1.5 px-3 py-2 text-left text-xs text-muted-foreground hover:text-foreground"
                >
                  <ChevronRight className={cn("size-3.5 transition-transform", showInherited && "rotate-90")} />
                  {inheritedHeaders.length} header{inheritedHeaders.length === 1 ? "" : "s"} inherited from the collection
                  <span className="ml-1 hidden truncate font-mono sm:inline">({inheritedHeaders.map((h) => h.key).join(", ")})</span>
                  {changedInherited > 0 && (
                    <span className="ml-auto shrink-0 rounded-full bg-warning/15 px-1.5 text-[10px] font-semibold text-warning">
                      {changedInherited} changed
                    </span>
                  )}
                </button>
                {showInherited && (
                  <div className="px-3 pb-3">
                    <KeyValueTable
                      fixedKeys
                      toggles
                      columnsId="headers"
                      rows={inheritedRows}
                      vars={vars}
                      descriptions
                      onChange={setInheritedRows}
                      rowActions={(row) =>
                        overrides[row.key.toLowerCase()] ? (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                size="icon-xs"
                                variant="ghost"
                                aria-label={`Reset ${row.key} to the collection value`}
                                onClick={() => resetInherited(row.key)}
                              >
                                <RotateCcw />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>Reset to the collection value</TooltipContent>
                          </Tooltip>
                        ) : null
                      }
                    />
                    <div className="mt-1.5 flex items-center gap-2 text-[11px] text-muted-foreground">
                      <span className="flex-1">
                        Edit a value or untick a header to change it for this request only; the collection keeps its value. A header with the same name below
                        also wins.
                      </span>
                      {changedInherited > 0 && (
                        <Button size="xs" variant="ghost" onClick={() => resetInherited()}>
                          <RotateCcw /> Reset all
                        </Button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
            <KeyValueTable
              columnsId="headers"
              rows={draft.headers}
              vars={vars}
              keySuggestions={COMMON_HEADERS}
              descriptions={draft.headers.some((h) => h.description)}
              onChange={(headers) => update((d) => ({ ...d, headers }))}
            />
            <p className="text-[11px] text-muted-foreground">
              Authorization and Content-Type are added automatically from the Authorization and Body tabs. See exactly what was sent in the response’s{" "}
              <em>Request</em> tab.
            </p>
          </TabsContent>

          <TabsContent value="body" className="mt-0 h-full min-h-64">
            <BodyEditor body={draft.body} onChange={(body) => update((d) => ({ ...d, body }))} vars={vars} method={draft.method} />
          </TabsContent>

          <TabsContent value="capture" className="mt-0">
            <CapturesEditor captures={draft.captures} onChange={(captures) => update((d) => ({ ...d, captures }))} />
          </TabsContent>

          <TabsContent value="docs" className="mt-0 flex max-w-3xl flex-col gap-3">
            {draft.docsUrl && (
              <a
                href={draft.docsUrl}
                target="_blank"
                rel="noreferrer noopener"
                className="inline-flex w-fit items-center gap-1.5 text-xs text-primary hover:underline"
              >
                <BookOpen className="size-3.5" /> Open the API reference <ExternalLink className="size-3" />
              </a>
            )}
            <textarea
              value={draft.description ?? ""}
              onChange={(e) => update((d) => ({ ...d, description: e.target.value }))}
              placeholder="Describe this request (Markdown supported)…"
              className="min-h-24 w-full rounded-md border bg-transparent p-2.5 text-[13px] outline-none focus-visible:border-ring"
            />
            {draft.description && (
              <div className="rounded-md border bg-muted/20 p-3">
                <Markdown source={draft.description} />
              </div>
            )}
          </TabsContent>
        </div>
      </Tabs>
    </div>
  );
}

/** An empty path variable leaves an empty segment (".../schemas/"), which often hits a different endpoint. */
function EmptyPathVariablesHint({ names }: { names: string[] }) {
  if (names.length === 0) return null;
  return (
    <p role="status" className="text-xs text-amber-700 dark:text-amber-400">
      {names.map((n, i) => (
        <React.Fragment key={n}>
          {i > 0 && ", "}
          <code className="font-mono">{n}</code>
        </React.Fragment>
      ))}{" "}
      {names.length === 1 ? "has" : "have"} no value, so that part of the path will be empty. The request may reach a different endpoint (for example a list
      instead of a single item).
    </p>
  );
}
