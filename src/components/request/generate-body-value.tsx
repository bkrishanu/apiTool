"use client";

import * as React from "react";
import { toast } from "sonner";
import { ChevronsUpDown, RotateCcw, Search, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { TimeZoneSearch, useCounter, useGenerateTimeZone } from "@/components/common/generate-menu";
import { generatedJsonValue, leafAt, locateJsonLeaves, replaceLeaf, type JsonLeaf } from "@/lib/json-locate";
import { generator, GENERATOR_KINDS, type Generator, type GeneratorKind } from "@/lib/variables";
import { cn } from "@/lib/utils";

/**
 * Pick a JSON body attribute and set it to a date-time (UTC or a chosen time zone), epoch time, UUID or counter — fixed now, or a
 * {{$variable}} that makes a new value on every send. The attribute under the editor's caret is
 * preselected.
 */
export function GenerateBodyValue({ raw, caret, onChange }: { raw: string; caret: number | null; onChange: (raw: string) => void }) {
  const [open, setOpen] = React.useState(false);
  const [filter, setFilter] = React.useState("");
  const [selected, setSelected] = React.useState<string | null>(null);
  const [mode, setMode] = React.useState<"fixed" | "dynamic">("fixed");
  const [tz, setTz] = useGenerateTimeZone();
  const counter = useCounter();

  const leaves = React.useMemo(() => (open ? locateJsonLeaves(raw) : undefined), [open, raw]);
  const f = filter.trim().toLowerCase();
  const list = (leaves ?? []).filter((l) => !f || l.path.toLowerCase().includes(f));
  const current = leaves?.find((l) => l.path === selected);

  const onOpenChange = (o: boolean) => {
    setOpen(o);
    if (!o) return;
    setFilter("");
    const found = locateJsonLeaves(raw);
    setSelected((caret !== null && found ? leafAt(found, caret)?.path : undefined) ?? null);
  };

  const apply = (kind: GeneratorKind) => {
    if (!current) return;
    const label = generator(kind, tz).label;
    onChange(replaceLeaf(raw, current, generatedJsonValue(kind, mode, current.type, tz)));
    toast.success(mode === "fixed" ? `Set “${current.path}” to a new ${label}` : `“${current.path}” now gets a new ${label} on every send`);
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <Button size="xs" variant="ghost" aria-label="Generate a value for a body attribute">
          <Sparkles /> Generate
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-96 p-0 text-sm">
        <div className="border-b px-3 py-2">
          <p className="font-medium">Generate a value for an attribute</p>
          <p className="text-[11px] text-muted-foreground">
            Date-time (ISO 8601, in UTC or the time zone below), epoch time, UUID or a counter that goes up by one on every send. Tip: put the cursor on an
            attribute first.
          </p>
        </div>
        {!leaves ? (
          <p className="px-3 py-4 text-xs text-destructive">The body is not valid JSON, so its attributes can’t be listed. Fix it (or Beautify) first.</p>
        ) : leaves.length === 0 ? (
          <p className="px-3 py-4 text-xs text-muted-foreground">The body has no attributes yet.</p>
        ) : (
          <>
            <div className="flex items-center gap-2 border-b px-3 py-1.5">
              <Search className="size-3.5 text-muted-foreground" />
              <input
                autoFocus
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Find an attribute"
                aria-label="Find an attribute"
                className="h-7 flex-1 bg-transparent text-xs outline-none"
              />
            </div>
            <div role="listbox" aria-label="Attribute" className="max-h-52 overflow-auto p-1">
              {list.map((l) => (
                <AttributeOption key={l.path} leaf={l} selected={l.path === selected} onSelect={() => setSelected(l.path)} />
              ))}
              {!list.length && <p className="px-2 py-2 text-xs text-muted-foreground">No attribute matches.</p>}
            </div>
            <div className="border-t px-3 py-2">
              <div role="radiogroup" aria-label="When to generate" className="mb-2 flex gap-3 text-xs">
                {(
                  [
                    ["fixed", "Fixed value, generated now"],
                    ["dynamic", "New value on every send"],
                  ] as const
                ).map(([m, label]) => (
                  <label key={m} className="flex cursor-pointer items-center gap-1.5">
                    <input type="radio" name="generate-mode" className="accent-primary" checked={mode === m} onChange={() => setMode(m)} />
                    {label}
                  </label>
                ))}
              </div>
              <TimeZoneSelect value={tz} onChange={setTz} />
              <div className="grid grid-cols-2 gap-1.5">
                {GENERATOR_KINDS.map((k) => {
                  const g: Generator = generator(k, tz);
                  const fixedOnly = g.dynamicOnly && mode === "fixed";
                  return (
                    <Button
                      key={k}
                      size="xs"
                      variant="outline"
                      disabled={!current || fixedOnly}
                      onClick={() => apply(k)}
                      className="justify-start"
                      title={fixedOnly ? `${g.label}: choose “New value on every send”` : g.label}
                    >
                      <span className="truncate">{g.label}</span>
                    </Button>
                  );
                })}
              </div>
              {!current && <p className="mt-1.5 text-[11px] text-muted-foreground">Choose the attribute to set.</p>}
              <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                <span>
                  Counter: next send uses <span className="font-mono text-foreground">{counter.next}</span>. Text around it is kept, e.g.{" "}
                  <code className="font-mono">{'"Sample {{$counter}}"'}</code>.
                </span>
                <Button size="xs" variant="ghost" disabled={counter.next === 1} onClick={counter.reset} className="shrink-0">
                  <RotateCcw /> Reset
                </Button>
              </div>
            </div>
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}

function TimeZoneSelect({ value, onChange }: { value: string; onChange: (tz: string) => void }) {
  const [open, setOpen] = React.useState(false);
  return (
    <div className="mb-2 flex items-center gap-2 text-xs">
      <span className="shrink-0 text-muted-foreground">Time zone</span>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button size="xs" variant="outline" aria-label="Time zone" className="h-7 min-w-0 flex-1 justify-between font-mono text-xs font-normal">
            <span className="truncate">{value}</span>
            <ChevronsUpDown className="text-muted-foreground" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-72 p-0">
          <TimeZoneSearch
            value={value}
            autoFocus
            onChange={(tz) => {
              onChange(tz);
              setOpen(false);
            }}
          />
        </PopoverContent>
      </Popover>
    </div>
  );
}

function AttributeOption({ leaf, selected, onSelect }: { leaf: JsonLeaf; selected: boolean; onSelect: () => void }) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      onClick={onSelect}
      className={cn("flex w-full items-center gap-3 rounded px-2 py-1 text-left text-xs hover:bg-muted", selected && "bg-primary/10 text-primary")}
    >
      <span className="min-w-0 flex-1 truncate font-mono" title={leaf.path}>
        {leaf.path}
      </span>
      <span className="max-w-32 shrink-0 truncate font-mono text-[11px] text-muted-foreground" title={leaf.raw}>
        {leaf.raw}
      </span>
    </button>
  );
}
