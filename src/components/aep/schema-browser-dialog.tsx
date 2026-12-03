"use client";

import * as React from "react";
import { toast } from "sonner";
import { AlertTriangle, Braces, ChevronRight, Copy, ExternalLink, Loader2, Network, RefreshCw, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { aepCall, envValue } from "@/lib/aep-client";
import { aepAuth, aepCollectionHeaders } from "@/lib/aep";
import { kv, newRequest } from "@/lib/factories";
import { newId } from "@/lib/id";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/store/workspace";

type Container = "tenant" | "global";

interface SchemaSummary {
  $id: string;
  "meta:altId"?: string;
  version?: string;
  title?: string;
}

interface XdmField {
  type?: string;
  "meta:xdmType"?: string;
  title?: string;
  description?: string;
  properties?: Record<string, XdmField>;
  items?: XdmField;
  enum?: unknown[];
  format?: string;
}

interface SchemaDetail extends XdmField {
  $id: string;
  "meta:class"?: string;
  "meta:altId"?: string;
  "meta:extends"?: string[];
  version?: string;
}

const LIST_ACCEPT = "application/vnd.adobe.xed-id+json";
const FULL_ACCEPT = "application/vnd.adobe.xed-full+json; version=1";

function typeLabel(f: XdmField): string {
  const t = f["meta:xdmType"] ?? f.type ?? "";
  if (t === "array" && f.items) return `${typeLabel(f.items)}[]`;
  return f.format ? `${t} (${f.format})` : t;
}

function childFields(f: XdmField): Record<string, XdmField> | undefined {
  if (f.properties) return f.properties;
  if (f.items?.properties) return f.items.properties;
  return undefined;
}

function matches(name: string, f: XdmField, q: string): boolean {
  if (!q) return true;
  if (name.toLowerCase().includes(q) || f.title?.toLowerCase().includes(q)) return true;
  const kids = childFields(f);
  return !!kids && Object.entries(kids).some(([n, c]) => matches(n, c, q));
}

function FieldNode({ name, field, path, depth, filter }: { name: string; field: XdmField; path: string; depth: number; filter: string }) {
  const kids = childFields(field);
  const [open, setOpen] = React.useState(depth < 1);
  const expanded = open || (!!filter && !!kids);
  if (!matches(name, field, filter)) return null;
  return (
    <div>
      <div className="group flex items-center gap-1.5 rounded py-0.5 pr-1 hover:bg-muted/60" style={{ paddingLeft: 4 + depth * 16 }}>
        {kids ? (
          <button type="button" onClick={() => setOpen((o) => !o)} aria-label={expanded ? "Collapse" : "Expand"} className="text-muted-foreground">
            <ChevronRight className={cn("size-3.5 transition-transform", expanded && "rotate-90")} />
          </button>
        ) : (
          <span className="w-3.5" />
        )}
        <span className="font-mono text-[12.5px]">{name}</span>
        <span className="font-mono text-[11px] text-primary">{typeLabel(field)}</span>
        {field.title && field.title !== name && <span className="truncate text-[11px] text-muted-foreground">{field.title}</span>}
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={`Copy path ${path}`}
          className="ml-auto opacity-0 group-hover:opacity-100"
          onClick={async () => {
            await navigator.clipboard.writeText(path);
            toast.success(`Copied ${path}`);
          }}
        >
          <Copy />
        </Button>
      </div>
      {expanded &&
        kids &&
        Object.entries(kids).map(([n, c]) => <FieldNode key={n} name={n} field={c} path={`${path}.${n}`} depth={depth + 1} filter={filter} />)}
    </div>
  );
}

export function SchemaBrowserDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const env = useWorkspace((s) => s.environments.find((e) => e.id === s.activeEnvironmentId));
  const openDraft = useWorkspace((s) => s.openDraft);
  const [container, setContainer] = React.useState<Container>("tenant");
  const [list, setList] = React.useState<SchemaSummary[] | null>(null);
  const [next, setNext] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [search, setSearch] = React.useState("");
  const [selected, setSelected] = React.useState<SchemaSummary | null>(null);
  const [detail, setDetail] = React.useState<SchemaDetail | null>(null);
  const [detailLoading, setDetailLoading] = React.useState(false);
  const [fieldFilter, setFieldFilter] = React.useState("");

  const loadList = React.useCallback(async (c: Container, start?: string) => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ limit: "100", orderby: "title" });
      if (start) qs.set("start", start);
      const { data } = await aepCall<{ results?: SchemaSummary[]; _page?: { next?: string | null } }>(
        "GET",
        `/data/foundation/schemaregistry/${c}/schemas?${qs}`,
        {
          headers: [["Accept", LIST_ACCEPT]],
        },
      );
      setList((prev) => (start ? [...(prev ?? []), ...(data?.results ?? [])] : (data?.results ?? [])));
      setNext(data?._page?.next ?? null);
    } catch (e) {
      setError((e as Error).message);
      if (!start) setList([]);
    } finally {
      setLoading(false);
    }
  }, []);

  const select = async (s: SchemaSummary) => {
    setSelected(s);
    setDetail(null);
    setDetailLoading(true);
    setError(null);
    try {
      const { data } = await aepCall<SchemaDetail>("GET", `/data/foundation/schemaregistry/${container}/schemas/${encodeURIComponent(s.$id)}`, {
        headers: [["Accept", FULL_ACCEPT]],
      });
      setDetail(data);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setDetailLoading(false);
    }
  };

  const openAsRequest = (s: SchemaSummary) => {
    openDraft(
      newRequest({
        name: `Schema: ${s.title ?? s.$id}`,
        url: `{{PLATFORM_GATEWAY}}/data/foundation/schemaregistry/${container}/schemas/${encodeURIComponent(s.$id)}`,
        headers: [kv("Accept", FULL_ACCEPT), ...aepCollectionHeaders(() => newId(), { sandbox: true })],
        auth: aepAuth(),
      }),
    );
    onClose();
  };

  const q = search.trim().toLowerCase();
  const filtered = (list ?? []).filter((s) => !q || s.title?.toLowerCase().includes(q) || s.$id.toLowerCase().includes(q));

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
    >
      <DialogContent
        className="flex h-[88vh] max-w-[calc(100%-2rem)] flex-col gap-3 sm:max-w-6xl"
        onOpenAutoFocus={() => {
          if (!list) void loadList(container);
        }}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Network className="size-4 text-primary" /> XDM schema browser
          </DialogTitle>
          <DialogDescription>
            Schemas in sandbox <code className="font-mono">{envValue(env, "SANDBOX_NAME") || "prod"}</code> for{" "}
            <strong>{env?.name ?? "the active environment"}</strong>. Hover a field to copy its path.
          </DialogDescription>
        </DialogHeader>
        {error && (
          <div className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs">
            <AlertTriangle className="mt-px size-3.5 shrink-0 text-destructive" />
            <span className="break-words">{error}</span>
          </div>
        )}
        <div className="grid min-h-0 flex-1 gap-3 grid-cols-[minmax(0,1fr)] md:grid-cols-[320px_minmax(0,1fr)]">
          <aside className="flex min-h-0 flex-col rounded-md border">
            <div className="flex items-center gap-1 border-b p-2">
              <div className="inline-flex rounded-md border p-0.5 text-xs">
                {(["tenant", "global"] as const).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => {
                      setContainer(c);
                      setSelected(null);
                      setDetail(null);
                      void loadList(c);
                    }}
                    className={cn(
                      "rounded px-2 py-0.5 capitalize",
                      container === c ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {c}
                  </button>
                ))}
              </div>
              <Button size="icon-xs" variant="ghost" className="ml-auto" aria-label="Refresh" onClick={() => void loadList(container)} disabled={loading}>
                {loading ? <Loader2 className="animate-spin" /> : <RefreshCw />}
              </Button>
            </div>
            <div className="relative border-b p-2">
              <Search className="pointer-events-none absolute top-1/2 left-4 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter schemas"
                className="h-7 w-full rounded-md border bg-transparent pr-2 pl-7 text-xs outline-none"
              />
            </div>
            <div className="min-h-0 flex-1 overflow-auto p-1">
              {loading && !list && <p className="p-3 text-xs text-muted-foreground">Loading schemas…</p>}
              {list && !filtered.length && !loading && <p className="p-3 text-xs text-muted-foreground">No schemas.</p>}
              {filtered.map((s) => (
                <button
                  key={s.$id}
                  type="button"
                  onClick={() => void select(s)}
                  className={cn("flex w-full flex-col rounded px-2 py-1.5 text-left hover:bg-muted", selected?.$id === s.$id && "bg-primary/10")}
                >
                  <span className="truncate text-[13px]">{s.title ?? s.$id}</span>
                  <span className="truncate font-mono text-[10.5px] text-muted-foreground">{s["meta:altId"] ?? s.$id}</span>
                </button>
              ))}
              {next && (
                <Button size="xs" variant="ghost" className="m-1" onClick={() => void loadList(container, next)} disabled={loading}>
                  Load more
                </Button>
              )}
            </div>
          </aside>

          <section className="flex min-h-0 flex-col rounded-md border">
            {!selected ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 text-xs text-muted-foreground">
                <Braces className="size-6" /> Select a schema to see its fields.
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-start gap-2 border-b p-3">
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">{selected.title ?? selected.$id}</div>
                    <div className="truncate font-mono text-[11px] text-muted-foreground">{selected.$id}</div>
                    {detail?.["meta:class"] && <div className="mt-1 truncate text-[11px] text-muted-foreground">Class: {detail["meta:class"]}</div>}
                    {detail?.description && <p className="mt-1 text-xs text-muted-foreground">{detail.description}</p>}
                  </div>
                  <Button size="xs" variant="outline" onClick={() => openAsRequest(selected)}>
                    <ExternalLink /> Open as request
                  </Button>
                </div>
                <div className="relative border-b p-2">
                  <Search className="pointer-events-none absolute top-1/2 left-4 size-3.5 -translate-y-1/2 text-muted-foreground" />
                  <input
                    value={fieldFilter}
                    onChange={(e) => setFieldFilter(e.target.value)}
                    placeholder="Filter fields"
                    className="h-7 w-full rounded-md border bg-transparent pr-2 pl-7 text-xs outline-none"
                  />
                </div>
                <div className="min-h-0 flex-1 overflow-auto p-2">
                  {detailLoading && (
                    <p className="flex items-center gap-2 p-2 text-xs text-muted-foreground">
                      <Loader2 className="size-3.5 animate-spin" /> Loading schema…
                    </p>
                  )}
                  {detail?.properties &&
                    Object.entries(detail.properties).map(([n, f]) => (
                      <FieldNode key={n} name={n} field={f} path={n} depth={0} filter={fieldFilter.trim().toLowerCase()} />
                    ))}
                  {detail && !detail.properties && <p className="p-2 text-xs text-muted-foreground">This schema has no properties.</p>}
                </div>
              </>
            )}
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
