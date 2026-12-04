"use client";

import * as React from "react";
import { toast } from "sonner";
import { FileUp, Trash2, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CodeEditor } from "@/components/common/code-editor";
import { KeyValueTable } from "@/components/common/kv-table";
import { VarInput } from "@/components/common/var-input";
import { GenerateButton } from "@/components/common/generate-menu";
import { GenerateBodyValue } from "./generate-body-value";
import { newId } from "@/lib/id";
import { bytesToBase64, formatBytes } from "@/lib/response";
import type { BodyMode, FormField, RawLanguage, RequestBody } from "@/lib/types";
import type { VarMap } from "@/lib/variables";
import { cn } from "@/lib/utils";

const MODES: { value: BodyMode; label: string }[] = [
  { value: "none", label: "none" },
  { value: "raw", label: "raw" },
  { value: "form-data", label: "form-data" },
  { value: "urlencoded", label: "x-www-form-urlencoded" },
  { value: "binary", label: "binary" },
];

const LANGS: { value: RawLanguage; label: string }[] = [
  { value: "json", label: "JSON" },
  { value: "text", label: "Text" },
  { value: "xml", label: "XML" },
  { value: "html", label: "HTML" },
  { value: "javascript", label: "JavaScript" },
];

/** Files are stored in the browser with the request, so keep them small. */
const MAX_FILE_BYTES = 2 * 1024 * 1024;

async function readFile(file: File): Promise<{ fileName: string; fileType: string; data: string } | undefined> {
  if (file.size > MAX_FILE_BYTES) {
    toast.error(`“${file.name}” is ${formatBytes(file.size)}. Files are limited to ${formatBytes(MAX_FILE_BYTES)}.`);
    return undefined;
  }
  const buf = new Uint8Array(await file.arrayBuffer());
  return { fileName: file.name, fileType: file.type || "application/octet-stream", data: bytesToBase64(buf) };
}

function FilePicker({ label, onFile }: { label: string; onFile: (f: { fileName: string; fileType: string; data: string }) => void }) {
  const ref = React.useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={ref}
        type="file"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (f) {
            const r = await readFile(f);
            if (r) onFile(r);
          }
          e.target.value = "";
        }}
      />
      <Button size="xs" variant="outline" onClick={() => ref.current?.click()}>
        <FileUp /> {label}
      </Button>
    </>
  );
}

function FormDataTable({ rows, onChange, vars }: { rows: FormField[]; onChange: (rows: FormField[]) => void; vars: VarMap }) {
  const make = (): FormField => ({ id: newId(), key: "", value: "", enabled: true, kind: "text" });
  const [ghost, setGhost] = React.useState<FormField>(make);
  const display = [...rows, ghost];
  const set = (row: FormField, patch: Partial<FormField>) => {
    if (row === ghost) {
      onChange([...rows, { ...ghost, ...patch }]);
      setGhost(make());
    } else onChange(rows.map((r) => (r.id === row.id ? { ...r, ...patch } : r)));
  };
  return (
    <div className="overflow-hidden rounded-md border">
      <table className="w-full table-fixed border-collapse text-[13px]">
        <colgroup>
          <col className="w-8" />
          <col className="w-[32%]" />
          <col className="w-24" />
          <col />
          <col className="w-[62px]" />
        </colgroup>
        <thead className="bg-muted/50 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
          <tr className="border-b">
            <th />
            <th className="px-2 py-1.5 text-left font-medium">Key</th>
            <th className="px-2 py-1.5 text-left font-medium">Type</th>
            <th className="px-2 py-1.5 text-left font-medium">Value</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {display.map((row) => {
            const isGhost = row === ghost;
            return (
              <tr key={row.id} className={cn("group border-b last:border-b-0", !row.enabled && !isGhost && "text-muted-foreground")}>
                <td className="px-2">
                  {!isGhost && <Checkbox checked={row.enabled} onCheckedChange={(v) => set(row, { enabled: !!v })} aria-label="Enabled" />}
                </td>
                <td className="border-l p-0">
                  <VarInput
                    bare
                    vars={vars}
                    value={row.key}
                    placeholder={isGhost ? "Add key" : "Key"}
                    onValueChange={(v) => set(row, { key: v })}
                    aria-label="Key"
                  />
                </td>
                <td className="border-l p-0">
                  <Select value={row.kind} onValueChange={(v) => set(row, { kind: v as "text" | "file" })}>
                    <SelectTrigger size="sm" aria-label="Field type" className="h-8! w-full rounded-none border-0 bg-transparent! text-xs shadow-none">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="text">Text</SelectItem>
                      <SelectItem value="file">File</SelectItem>
                    </SelectContent>
                  </Select>
                </td>
                <td className="border-l p-0">
                  {row.kind === "file" ? (
                    <div className="flex items-center gap-2 px-2 py-1">
                      <FilePicker
                        label={row.fileData ? "Replace" : "Choose file"}
                        onFile={(f) => set(row, { fileName: f.fileName, fileType: f.fileType, fileData: f.data })}
                      />
                      <span className="truncate text-xs text-muted-foreground">
                        {row.fileName
                          ? `${row.fileName}${row.fileData ? ` · ${formatBytes(Math.round((row.fileData.length * 3) / 4))}` : " (re-select the file)"}`
                          : "No file"}
                      </span>
                    </div>
                  ) : (
                    <VarInput bare vars={vars} value={row.value} placeholder="" onValueChange={(v) => set(row, { value: v })} aria-label="Value" />
                  )}
                </td>
                <td className="border-l px-1 text-right">
                  {!isGhost && row.kind === "text" && (
                    <GenerateButton
                      target={row.key}
                      onGenerate={(value) => set(row, { value })}
                      className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100"
                    />
                  )}
                  {!isGhost && (
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      aria-label="Delete row"
                      className="text-muted-foreground opacity-0 group-hover:opacity-100"
                      onClick={() => onChange(rows.filter((r) => r.id !== row.id))}
                    >
                      <Trash2 />
                    </Button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function BodyEditor({ body, onChange, vars, method }: { body: RequestBody; onChange: (b: RequestBody) => void; vars: VarMap; method: string }) {
  const [caret, setCaret] = React.useState<number | null>(null);
  const beautify = () => {
    if (body.rawLanguage !== "json") return;
    try {
      // keep {{vars}} that are used as bare JSON values working: quote, format, unquote
      const placeholder = body.raw.replace(/(:\s*)(\{\{[^}]+\}\})(?=\s*[,}\]])/g, '$1"__FERRY__$2"');
      const pretty = JSON.stringify(JSON.parse(placeholder), null, 2).replace(/"__FERRY__(\{\{[^}]+\}\})"/g, "$1");
      onChange({ ...body, raw: pretty });
    } catch (e) {
      toast.error("The body is not valid JSON", { description: (e as Error).message });
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div role="radiogroup" aria-label="Body type" className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {MODES.map((m) => (
            <label key={m.value} className="flex cursor-pointer items-center gap-1.5 text-xs">
              <input
                type="radio"
                name="body-mode"
                className="accent-primary"
                checked={body.mode === m.value}
                onChange={() => onChange({ ...body, mode: m.value })}
              />
              <span className={cn(body.mode === m.value ? "font-medium text-foreground" : "text-muted-foreground")}>{m.label}</span>
            </label>
          ))}
        </div>
        {body.mode === "raw" && (
          <div className="ml-auto flex items-center gap-2">
            <Select value={body.rawLanguage} onValueChange={(v) => onChange({ ...body, rawLanguage: v as RawLanguage })}>
              <SelectTrigger size="sm" aria-label="Body language" className="h-7! w-28 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {LANGS.map((l) => (
                  <SelectItem key={l.value} value={l.value}>
                    {l.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {body.rawLanguage === "json" && (
              <>
                <GenerateBodyValue raw={body.raw} caret={caret} onChange={(raw) => onChange({ ...body, raw })} />
                <Button size="xs" variant="ghost" onClick={beautify}>
                  <Wand2 /> Beautify
                </Button>
              </>
            )}
          </div>
        )}
      </div>

      {(method === "GET" || method === "HEAD") && body.mode !== "none" && <p className="text-xs text-warning">{method} requests are sent without a body.</p>}

      {body.mode === "none" && <p className="py-6 text-center text-xs text-muted-foreground">This request does not have a body.</p>}

      {body.mode === "raw" && (
        <div className="min-h-48 flex-1 overflow-hidden rounded-md border">
          <CodeEditor
            value={body.raw}
            onChange={(raw) => onChange({ ...body, raw })}
            onCursor={setCaret}
            language={body.rawLanguage}
            vars={vars}
            placeholder="Request body"
          />
        </div>
      )}

      {body.mode === "form-data" && <FormDataTable rows={body.formData} onChange={(formData) => onChange({ ...body, formData })} vars={vars} />}

      {body.mode === "urlencoded" && (
        <KeyValueTable columnsId="body" rows={body.urlencoded} onChange={(urlencoded) => onChange({ ...body, urlencoded })} vars={vars} />
      )}

      {body.mode === "binary" && (
        <div className="flex items-center gap-3 rounded-md border border-dashed px-4 py-6">
          <FilePicker label={body.binary ? "Replace file" : "Choose file"} onFile={(f) => onChange({ ...body, binary: f })} />
          <span className="text-xs text-muted-foreground">
            {body.binary
              ? `${body.binary.fileName} · ${body.binary.fileType} · ${formatBytes(Math.round((body.binary.data.length * 3) / 4))}`
              : `Up to ${formatBytes(MAX_FILE_BYTES)}. The file is stored with the request in this browser.`}
          </span>
        </div>
      )}
    </div>
  );
}
