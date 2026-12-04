"use client";

import * as React from "react";
import { toast } from "sonner";
import { FileJson, Link2, Loader2, Terminal, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { countRequests } from "@/lib/tree";
import { detectImportKind, ImportError, mergeVariables, parseCollectionJson, parseEnvironmentJson, parseWorkspaceJson } from "@/lib/importers";
import { collectionFromOpenApi, parseOpenApiText } from "@/lib/openapi/import";
import { decodeBody } from "@/lib/response";
import { send } from "@/lib/transport";
import { useWorkspace } from "@/store/workspace";
import { cn } from "@/lib/utils";
import { CurlImport, looksLikeCurl } from "./curl-import";

export type ImportTab = "data" | "curl";

const FORMAT_LABEL: Record<string, string> = {
  ferry: "Ferry export",
  postman: "Postman",
  array: "Array of key/value pairs",
  object: "Flat JSON object",
};

/**
 * The one Import dialog: collections, OpenAPI, environments (files, URLs or pasted JSON), workspace
 * backups and — on its cURL tab — cURL commands. A cURL command pasted on the first tab switches tabs.
 * Opened with defaultKind "environment" (from an environment's editor) it imports only variables.
 */
export function ImportDialog({
  open,
  onClose,
  defaultKind,
  defaultEnvTarget = "new",
  initialTab = "data",
}: {
  open: boolean;
  onClose: () => void;
  defaultKind?: "environment";
  defaultEnvTarget?: string;
  initialTab?: ImportTab;
}) {
  const allowCurl = defaultKind !== "environment";
  const [tab, setTab] = React.useState<ImportTab>(allowCurl ? initialTab : "data");
  const [curlText, setCurlText] = React.useState("");
  const ws = useWorkspace();
  const [text, setText] = React.useState("");
  const [fileName, setFileName] = React.useState<string | null>(null);
  const [envTarget, setEnvTarget] = React.useState<string>(defaultEnvTarget);
  const [envName, setEnvName] = React.useState("");
  const [workspaceMode, setWorkspaceMode] = React.useState<"merge" | "replace">("merge");
  const [dragOver, setDragOver] = React.useState(false);
  const fileRef = React.useRef<HTMLInputElement>(null);
  const [url, setUrl] = React.useState("");
  const [fetching, setFetching] = React.useState(false);

  const kind = React.useMemo(() => (text.trim() ? detectImportKind(text) : null), [text]);
  const effectiveKind = kind === "environment" || (defaultKind === "environment" && kind === "unknown") ? "environment" : kind;

  const preview = React.useMemo(() => {
    if (!text.trim()) return null;
    try {
      if (effectiveKind === "openapi") {
        const col = collectionFromOpenApi(parseOpenApiText(text)!);
        return { ok: true as const, summary: `OpenAPI “${col.name}” · ${countRequests(col.items)} requests → new collection with a {{baseUrl}} variable` };
      }
      if (effectiveKind === "collection") {
        const { collection, format } = parseCollectionJson(text);
        return { ok: true as const, summary: `${FORMAT_LABEL[format]} collection “${collection.name}” · ${countRequests(collection.items)} requests` };
      }
      if (effectiveKind === "workspace") {
        const w = parseWorkspaceJson(text);
        return {
          ok: true as const,
          summary: `Workspace backup · ${w.collections.length} collections, ${w.environments.length} environments, ${w.globals.length} globals`,
        };
      }
      const env = parseEnvironmentJson(text);
      const adobe = env.adobe
        ? ` · Adobe Developer Console credentials${env.adobe.mapped.length ? ` (${env.adobe.mapped.join(", ")})` : ""}${env.adobe.added.length ? `, ${env.adobe.added.length} AEP variables added` : ""}`
        : "";
      return {
        ok: true as const,
        summary: `${FORMAT_LABEL[env.format]} · ${env.variables.length} variables${env.name ? ` · “${env.name}”` : ""}${adobe}`,
        env,
      };
    } catch (e) {
      return { ok: false as const, summary: e instanceof ImportError ? e.message : `Could not read this JSON: ${(e as Error).message}` };
    }
  }, [text, effectiveKind]);

  const reset = () => {
    setCurlText("");
    setTab(allowCurl ? initialTab : "data");
    setText("");
    setFileName(null);
    setEnvName("");
    setEnvTarget(defaultEnvTarget);
  };

  const loadFile = async (file: File) => {
    if (file.size > 10 * 1024 * 1024) {
      toast.error("That file is larger than 10 MB.");
      return;
    }
    setFileName(file.name);
    setText(await file.text());
  };

  const fetchUrl = async () => {
    if (!url.trim()) return;
    setFetching(true);
    try {
      const res = await send(
        { method: "GET", url: url.trim(), headers: [["Accept", "application/json, application/yaml, text/yaml, */*"]], body: null },
        useWorkspace.getState().settings,
        new AbortController().signal,
      );
      if (res.status >= 400) throw new Error(`HTTP ${res.status} ${res.statusText}`);
      setText(decodeBody(res.body));
      setFileName(url.trim().split("/").pop() || url.trim());
    } catch (e) {
      toast.error("Could not download the file", { description: (e as Error).message });
    } finally {
      setFetching(false);
    }
  };

  const doImport = () => {
    try {
      if (effectiveKind === "openapi") {
        const col = collectionFromOpenApi(parseOpenApiText(text)!);
        ws.addCollection(col);
        ws.setSidebarView("collections");
        toast.success(`Imported “${col.name}” — set {{baseUrl}} and credentials in the collection settings`);
      } else if (effectiveKind === "collection") {
        const { collection } = parseCollectionJson(text);
        ws.addCollection(collection);
        ws.setSidebarView("collections");
        toast.success(`Imported “${collection.name}”`);
      } else if (effectiveKind === "workspace") {
        ws.replaceWorkspace(parseWorkspaceJson(text), workspaceMode);
        toast.success(workspaceMode === "replace" ? "Workspace restored" : "Workspace merged");
      } else {
        const env = parseEnvironmentJson(text);
        if (envTarget === "new") {
          const id = ws.createEnvironment(envName.trim() || env.name || fileName?.replace(/\.json$/i, "") || "Imported environment", env.variables);
          if (env.color) ws.updateEnvironment(id, { color: env.color });
          ws.setActiveEnvironment(id);
          toast.success(`Created environment with ${env.variables.length} variables`);
        } else if (envTarget === "globals") {
          ws.setGlobals(mergeVariables(ws.globals, env.variables));
          toast.success(`Merged ${env.variables.length} variables into globals`);
        } else {
          const target = ws.environments.find((e) => e.id === envTarget);
          if (target) ws.updateEnvironment(target.id, { variables: mergeVariables(target.variables, env.variables) });
          toast.success(`Merged ${env.variables.length} variables into “${target?.name}”`);
        }
        ws.setSidebarView("environments");
      }
      reset();
      onClose();
    } catch (e) {
      toast.error("Import failed", { description: (e as Error).message });
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) {
          reset();
          onClose();
        }
      }}
    >
      <DialogContent className="flex max-h-[90dvh] flex-col gap-3 sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{defaultKind === "environment" ? "Import variables" : "Import"}</DialogTitle>
          <DialogDescription>
            {tab === "curl" ? (
              "Paste a cURL command (bash or cmd style). Method, URL, headers, body, form fields and basic auth are recognised."
            ) : (
              <>
                Drop, paste or fetch: OpenAPI / Swagger (JSON or YAML), Postman / Ferry collections, environments (Postman, Ferry, an array of{" "}
                <code className="font-mono">{"{key, value}"}</code>, or a flat <code className="font-mono">{'{"KEY": "value"}'}</code> object) or a Ferry
                workspace backup.
              </>
            )}
          </DialogDescription>
        </DialogHeader>
        {allowCurl && (
          <div role="tablist" aria-label="What to import" className="flex w-fit gap-0.5 rounded-lg bg-muted p-0.5 text-xs font-medium">
            {(
              [
                ["data", FileJson, "File, URL or JSON"],
                ["curl", Terminal, "cURL command"],
              ] as const
            ).map(([id, Icon, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
                className={cn(
                  "flex items-center gap-1.5 rounded-md px-2.5 py-1 transition-colors",
                  tab === id ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className="size-3.5" /> {label}
              </button>
            ))}
          </div>
        )}
        {tab === "curl" ? (
          <CurlImport
            text={curlText}
            onText={setCurlText}
            onDone={() => {
              reset();
              onClose();
            }}
            onCancel={() => {
              reset();
              onClose();
            }}
          />
        ) : (
          <>
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                const f = e.dataTransfer.files?.[0];
                if (f) void loadFile(f);
              }}
              className={cn("flex flex-col gap-2 rounded-lg border border-dashed p-3 transition-colors", dragOver && "border-primary bg-primary/5")}
            >
              <div className="flex items-center gap-2">
                <input
                  ref={fileRef}
                  type="file"
                  accept=".json,.yaml,.yml,application/json,application/yaml,text/yaml"
                  className="hidden"
                  onChange={(e) => e.target.files?.[0] && void loadFile(e.target.files[0])}
                />
                <Button size="sm" variant="outline" onClick={() => fileRef.current?.click()}>
                  <Upload /> Choose file
                </Button>
                <span className="truncate text-xs text-muted-foreground">
                  {fileName ? (
                    <>
                      <FileJson className="mr-1 inline size-3.5" />
                      {fileName}
                    </>
                  ) : (
                    "…or drop a .json / .yaml file here, or paste below"
                  )}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Link2 className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && void fetchUrl()}
                    placeholder="https://example.com/openapi.yaml"
                    className="h-8 pl-7 text-xs"
                    aria-label="Import from URL"
                  />
                </div>
                <Button size="sm" variant="outline" onClick={() => void fetchUrl()} disabled={!url.trim() || fetching}>
                  {fetching && <Loader2 className="animate-spin" />} Fetch
                </Button>
              </div>
              <Textarea
                value={text}
                onChange={(e) => {
                  if (allowCurl && looksLikeCurl(e.target.value)) {
                    setCurlText(e.target.value);
                    setTab("curl");
                    return;
                  }
                  setText(e.target.value);
                  setFileName(null);
                }}
                placeholder={'{\n  "CLIENT_ID": "…",\n  "IMS_ORG": "…@AdobeOrg",\n  "SANDBOX_NAME": "prod"\n}'}
                className="max-h-64 min-h-36 font-mono text-xs"
                spellCheck={false}
              />
            </div>

            {preview && <p className={cn("text-xs", preview.ok ? "text-success" : "text-destructive")}>{preview.summary}</p>}

            {preview?.ok && effectiveKind === "environment" && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <Label>Import into</Label>
                  <Select value={envTarget} onValueChange={setEnvTarget}>
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="new">A new environment</SelectItem>
                      <SelectItem value="globals">Globals (merge)</SelectItem>
                      {ws.environments.map((e) => (
                        <SelectItem key={e.id} value={e.id}>
                          {e.name} (merge)
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                {envTarget === "new" && (
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="env-name">Environment name</Label>
                    <Input
                      id="env-name"
                      value={envName}
                      onChange={(e) => setEnvName(e.target.value)}
                      placeholder={(preview && "env" in preview && preview.env?.name) || fileName?.replace(/\.json$/i, "") || "e.g. AEP – Dev sandbox"}
                    />
                  </div>
                )}
              </div>
            )}

            {preview?.ok && effectiveKind === "workspace" && (
              <div className="flex flex-col gap-1.5">
                <Label>Mode</Label>
                <Select value={workspaceMode} onValueChange={(v) => setWorkspaceMode(v as "merge" | "replace")}>
                  <SelectTrigger className="w-72">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="merge">Merge with my workspace</SelectItem>
                    <SelectItem value="replace">Replace my workspace</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}

            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => {
                  reset();
                  onClose();
                }}
              >
                Cancel
              </Button>
              <Button onClick={doImport} disabled={!preview?.ok}>
                Import
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
