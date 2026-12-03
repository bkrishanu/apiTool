"use client";

import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { newCapture } from "@/lib/factories";
import type { Capture, CaptureSource, VariableScope } from "@/lib/types";

export function CapturesEditor({ captures, onChange }: { captures: Capture[]; onChange: (c: Capture[]) => void }) {
  const update = (id: string, patch: Partial<Capture>) => onChange(captures.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  return (
    <div className="flex max-w-4xl flex-col gap-3">
      <p className="text-xs text-muted-foreground">
        After a response arrives, copy values from it into variables — e.g. capture <code className="font-mono">access_token</code> into{" "}
        <code className="font-mono">{"{{ACCESS_TOKEN}}"}</code>, or an id from a create call to use in the next request. Paths use dot / bracket notation:{" "}
        <code className="font-mono">data.items[0].id</code>.
      </p>
      {captures.length > 0 && (
        <div className="overflow-hidden rounded-md border">
          <table className="w-full table-fixed border-collapse text-[13px]">
            <colgroup>
              <col className="w-8" />
              <col className="w-[26%]" />
              <col className="w-32" />
              <col />
              <col className="w-36" />
              <col className="w-9" />
            </colgroup>
            <thead className="bg-muted/50 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
              <tr className="border-b">
                <th />
                <th className="px-2 py-1.5 text-left font-medium">Variable</th>
                <th className="px-2 py-1.5 text-left font-medium">From</th>
                <th className="px-2 py-1.5 text-left font-medium">Path / header</th>
                <th className="px-2 py-1.5 text-left font-medium">Save to</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {captures.map((c) => (
                <tr key={c.id} className="group border-b last:border-b-0">
                  <td className="px-2">
                    <Checkbox checked={c.enabled} onCheckedChange={(v) => update(c.id, { enabled: !!v })} aria-label="Enabled" />
                  </td>
                  <td className="border-l p-0">
                    <input
                      className="h-8 w-full bg-transparent px-2.5 font-mono text-[12.5px] outline-none focus:bg-muted/40"
                      placeholder="ACCESS_TOKEN"
                      aria-label="Variable name"
                      value={c.variable}
                      onChange={(e) => update(c.id, { variable: e.target.value.replace(/[{}\s]/g, "") })}
                    />
                  </td>
                  <td className="border-l p-0">
                    <Select value={c.source} onValueChange={(v) => update(c.id, { source: v as CaptureSource })}>
                      <SelectTrigger size="sm" aria-label="Capture from" className="h-8! w-full rounded-none border-0 bg-transparent! text-xs shadow-none">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="body">JSON body</SelectItem>
                        <SelectItem value="header">Header</SelectItem>
                        <SelectItem value="status">Status code</SelectItem>
                      </SelectContent>
                    </Select>
                  </td>
                  <td className="border-l p-0">
                    <input
                      className="h-8 w-full bg-transparent px-2.5 font-mono text-[12.5px] outline-none focus:bg-muted/40 disabled:opacity-50"
                      placeholder={c.source === "header" ? "Location" : "access_token"}
                      aria-label="Path or header"
                      value={c.path}
                      disabled={c.source === "status"}
                      onChange={(e) => update(c.id, { path: e.target.value })}
                    />
                  </td>
                  <td className="border-l p-0">
                    <Select value={c.scope} onValueChange={(v) => update(c.id, { scope: v as VariableScope })}>
                      <SelectTrigger size="sm" aria-label="Save to" className="h-8! w-full rounded-none border-0 bg-transparent! text-xs shadow-none">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="environment">Environment</SelectItem>
                        <SelectItem value="collection">Collection</SelectItem>
                        <SelectItem value="global">Globals</SelectItem>
                      </SelectContent>
                    </Select>
                  </td>
                  <td className="border-l px-1 text-right">
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      aria-label="Delete capture"
                      className="text-muted-foreground opacity-0 group-hover:opacity-100"
                      onClick={() => onChange(captures.filter((x) => x.id !== c.id))}
                    >
                      <Trash2 />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div>
        <Button size="sm" variant="outline" onClick={() => onChange([...captures, newCapture()])}>
          <Plus /> Add capture
        </Button>
      </div>
    </div>
  );
}
