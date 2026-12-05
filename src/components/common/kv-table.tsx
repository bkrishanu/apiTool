"use client";

import * as React from "react";
import { ChevronDown, Eye, EyeOff, KeyRound, ListChecks, Trash2, TextCursorInput } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ResolvedValue, VarInput } from "./var-input";
import { GenerateButton } from "./generate-menu";
import { newId } from "@/lib/id";
import type { KeyValue, Variable } from "@/lib/types";
import type { VarKind, VarMap } from "@/lib/variables";
import { cn } from "@/lib/utils";

type Row = KeyValue & Partial<Pick<Variable, "secret">>;

export interface KeyValueTableProps<T extends Row> {
  rows: T[];
  onChange?: (rows: T[]) => void;
  vars: VarMap;
  keyPlaceholder?: string;
  valuePlaceholder?: string;
  /** Show a secret toggle per row (environment / collection variables). */
  secrets?: boolean;
  /** Show the description column. */
  descriptions?: boolean;
  readOnly?: boolean;
  /** Fixed keys (path variables): keys are not editable and rows cannot be added/removed. */
  fixedKeys?: boolean;
  keySuggestions?: string[];
  /** Standard values for a row's key (e.g. Content-Type → application/json), offered in a pick list beside the value. */
  valueSuggestions?: (key: string) => string[] | undefined;
  /** Allow toggling a "key: value" text editor. */
  bulkEdit?: boolean;
  emptyHint?: React.ReactNode;
  makeRow?: () => T;
  /** Show the enable checkbox. Default: on, except for fixed keys (path variables are always applied). */
  toggles?: boolean;
  /** Per-row "generate UTC time / epoch / UUID" button (default on for editable tables). */
  generate?: boolean;
  /** Colour the table by variable scope (environment / collection / global). */
  accent?: VarKind;
  /** Column widths are remembered per id (e.g. "headers", "env"), so tables of one kind share them. */
  columnsId?: string;
  /** Extra content in a row's action cell (before delete). */
  rowActions?: (row: T) => React.ReactNode;
}

type ColumnWidths = { key?: number; desc?: number };
const MIN_COL = 72;

function loadWidths(id: string): ColumnWidths {
  try {
    return JSON.parse(localStorage.getItem(`ferry-kv-cols:${id}`) ?? "{}") as ColumnWidths;
  } catch {
    return {};
  }
}

/** Drag the right edge of the key / value header to resize; double-click resets. */
function useColumnWidths(id: string) {
  // the workspace renders client-side only, so localStorage is available on first render
  const [widths, setWidths] = React.useState<ColumnWidths>(() => loadWidths(id));
  const save = React.useCallback(
    (w: ColumnWidths) => {
      setWidths(w);
      try {
        localStorage.setItem(`ferry-kv-cols:${id}`, JSON.stringify(w));
      } catch {
        /* storage full or blocked: widths just aren't remembered */
      }
    },
    [id],
  );
  return [widths, save] as const;
}

function ResizeHandle({ label, onDrag, onReset }: { label: string; onDrag: (dx: number, phase: "start" | "move" | "end") => void; onReset: () => void }) {
  return (
    <span
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      title="Drag to resize · double-click to reset"
      onDoubleClick={onReset}
      onPointerDown={(e) => {
        e.preventDefault();
        const startX = e.clientX;
        const el = e.currentTarget;
        el.setPointerCapture(e.pointerId);
        onDrag(0, "start");
        const move = (ev: PointerEvent) => onDrag(ev.clientX - startX, "move");
        const up = (ev: PointerEvent) => {
          onDrag(ev.clientX - startX, "end");
          el.removeEventListener("pointermove", move);
          el.removeEventListener("pointerup", up);
          el.removeEventListener("pointercancel", up);
        };
        el.addEventListener("pointermove", move);
        el.addEventListener("pointerup", up);
        el.addEventListener("pointercancel", up);
      }}
      className="absolute -right-1.5 top-0 z-10 h-full w-3 cursor-col-resize touch-none select-none after:absolute after:inset-y-1 after:left-1/2 after:w-px after:-translate-x-1/2 after:bg-border hover:after:w-0.5 hover:after:bg-primary"
    />
  );
}

/** Chevron beside a value: pick one of the standard values for this key; typing any other value still works. */
function ValuePicker({ name, values, current, onPick }: { name: string; values: string[]; current: string; onPick: (value: string) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={`Choose a value for ${name}`}
          title="Choose a standard value (or type your own)"
          className="mr-1 shrink-0 text-muted-foreground"
        >
          <ChevronDown />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-80 w-80 overflow-y-auto">
        <DropdownMenuLabel className="text-[11px] font-normal text-muted-foreground">
          Standard values for <code className="font-mono">{name}</code> · or type your own
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuRadioGroup value={current} onValueChange={onPick}>
          {values.map((v) => (
            <DropdownMenuRadioItem key={v} value={v} className="font-mono text-xs">
              <span className="truncate" title={v}>
                {v}
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function defaultRow(): Row {
  return { id: newId(), key: "", value: "", enabled: true };
}

function toBulk(rows: Row[]): string {
  return rows.map((r) => `${r.enabled ? "" : "// "}${r.key}: ${r.value}`).join("\n");
}

function fromBulk<T extends Row>(text: string, previous: T[], make: () => T): T[] {
  return text
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .map((line) => {
      const disabled = line.trimStart().startsWith("//");
      const l = disabled ? line.trimStart().slice(2).trimStart() : line;
      const idx = l.indexOf(":");
      const key = (idx < 0 ? l : l.slice(0, idx)).trim();
      const value = idx < 0 ? "" : l.slice(idx + 1).trim();
      const prev = previous.find((p) => p.key === key);
      return { ...(prev ?? make()), key, value, enabled: !disabled };
    });
}

export function KeyValueTable<T extends Row>({
  rows,
  onChange,
  vars,
  keyPlaceholder = "Key",
  valuePlaceholder = "Value",
  secrets,
  descriptions,
  readOnly,
  fixedKeys,
  keySuggestions,
  valueSuggestions,
  bulkEdit = true,
  emptyHint,
  makeRow,
  toggles: togglesProp,
  generate = true,
  accent,
  columnsId = "kv",
  rowActions,
}: KeyValueTableProps<T>) {
  const [bulk, setBulk] = React.useState(false);
  const [bulkText, setBulkText] = React.useState("");
  const [revealed, setRevealed] = React.useState<Record<string, boolean>>({});
  const listId = React.useId();
  const make = React.useCallback(() => (makeRow ? makeRow() : (defaultRow() as T)), [makeRow]);
  // The trailing "ghost" row becomes a real row on first input; its key carries over so focus is kept.
  const [ghost, setGhost] = React.useState<T>(make);

  const editable = !readOnly && !!onChange;
  const update = (id: string, patch: Partial<T>) => onChange?.(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const remove = (id: string) => onChange?.(rows.filter((r) => r.id !== id));
  const addFromGhost = (patch: Partial<T>) => {
    onChange?.([...rows, { ...ghost, ...patch }]);
    setGhost(make());
  };

  const allEnabled = rows.length > 0 && rows.every((r) => r.enabled);
  // Path variables are always applied (the :name is in the URL), so there is nothing to toggle.
  const toggles = togglesProp ?? !fixedKeys;
  const columnCount = (toggles ? 1 : 0) + 3 + (descriptions ? 1 : 0);
  const display = editable && !fixedKeys ? [...rows, ghost] : rows;
  const showGenerate = generate && editable;
  const actionWidth = (secrets ? 84 : 36) + (showGenerate ? 26 : 0) + (rowActions ? 26 : 0);

  const tableRef = React.useRef<HTMLTableElement>(null);
  const [widths, saveWidths] = useColumnWidths(columnsId);
  const [live, setLive] = React.useState<ColumnWidths | null>(null);
  const shown = live ?? widths;
  const dragStart = React.useRef<{ key: number; desc: number; total: number }>({ key: 0, desc: 0, total: 0 });
  const measureCols = () => {
    const ths = tableRef.current?.querySelectorAll<HTMLTableCellElement>("thead th[data-col]");
    const get = (name: string) => [...(ths ?? [])].find((t) => t.dataset.col === name)?.getBoundingClientRect().width ?? 0;
    dragStart.current = { key: get("key"), desc: get("desc"), total: tableRef.current?.getBoundingClientRect().width ?? 0 };
  };
  const dragKey = (dx: number, phase: "start" | "move" | "end") => {
    if (phase === "start") return measureCols();
    const { key, desc, total } = dragStart.current;
    const max = total - (desc || 0) - actionWidth - (toggles ? 32 : 0) - MIN_COL;
    const next = { ...widths, key: Math.round(Math.min(Math.max(MIN_COL, key + dx), Math.max(MIN_COL, max))) };
    if (phase === "end") {
      setLive(null);
      saveWidths(next);
    } else setLive(next);
  };
  const dragValue = (dx: number, phase: "start" | "move" | "end") => {
    if (phase === "start") return measureCols();
    const { key, desc, total } = dragStart.current;
    const max = total - key - actionWidth - (toggles ? 32 : 0) - MIN_COL;
    const next = { ...widths, desc: Math.round(Math.min(Math.max(MIN_COL, desc - dx), Math.max(MIN_COL, max))) };
    if (phase === "end") {
      setLive(null);
      saveWidths(next);
    } else setLive(next);
  };

  if (bulk && editable && !fixedKeys) {
    return (
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>
            One per line as <code className="font-mono">key: value</code>. Prefix with <code className="font-mono">{"//"}</code> to disable.
          </span>
          <Button
            size="xs"
            variant="ghost"
            onClick={() => {
              onChange?.(fromBulk(bulkText, rows, make));
              setBulk(false);
            }}
          >
            <ListChecks /> Key-value edit
          </Button>
        </div>
        <Textarea value={bulkText} onChange={(e) => setBulkText(e.target.value)} className="min-h-40 font-mono text-xs" spellCheck={false} />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1.5">
      {keySuggestions && (
        <datalist id={listId}>
          {keySuggestions.map((k) => (
            <option key={k} value={k} />
          ))}
        </datalist>
      )}
      <div
        className={cn("overflow-hidden rounded-md border", accent && "border-l-[3px]")}
        data-accent={accent}
        style={accent ? { borderLeftColor: `var(--var-${accent === "environment" ? "env" : accent})` } : undefined}
      >
        <table ref={tableRef} className="w-full table-fixed border-collapse text-[13px]">
          <colgroup>
            {toggles && <col className="w-8" />}
            <col className={shown.key ? undefined : descriptions ? "w-[30%]" : "w-[38%]"} style={shown.key ? { width: shown.key } : undefined} />
            <col />
            {descriptions && <col className={shown.desc ? undefined : "w-[26%]"} style={shown.desc ? { width: shown.desc } : undefined} />}
            <col style={{ width: actionWidth }} />
          </colgroup>
          <thead className="bg-muted/50 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
            <tr className="border-b">
              {toggles && (
                <th className="px-2 py-1.5 text-left">
                  {editable && rows.length > 0 && (
                    <Checkbox checked={allEnabled} aria-label="Toggle all" onCheckedChange={(v) => onChange?.(rows.map((r) => ({ ...r, enabled: !!v })))} />
                  )}
                </th>
              )}
              <th data-col="key" className="relative px-2 py-1.5 text-left font-medium">
                {keyPlaceholder}
                <ResizeHandle label={`Resize ${keyPlaceholder} column`} onDrag={dragKey} onReset={() => saveWidths({ ...widths, key: undefined })} />
              </th>
              <th data-col="value" className="relative px-2 py-1.5 text-left font-medium">
                {valuePlaceholder}
                {descriptions && (
                  <ResizeHandle label={`Resize ${valuePlaceholder} column`} onDrag={dragValue} onReset={() => saveWidths({ ...widths, desc: undefined })} />
                )}
              </th>
              {descriptions && (
                <th data-col="desc" className="px-2 py-1.5 text-left font-medium">
                  Description
                </th>
              )}
              <th className="px-1 py-1 text-right">
                {editable && bulkEdit && !fixedKeys && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        size="icon-xs"
                        variant="ghost"
                        aria-label="Bulk edit"
                        onClick={() => {
                          setBulkText(toBulk(rows));
                          setBulk(true);
                        }}
                      >
                        <TextCursorInput />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Bulk edit</TooltipContent>
                  </Tooltip>
                )}
              </th>
            </tr>
          </thead>
          <tbody>
            {display.length === 0 && (
              <tr>
                <td colSpan={columnCount} className="px-3 py-4 text-center text-xs text-muted-foreground">
                  {emptyHint ?? "Nothing here."}
                </td>
              </tr>
            )}
            {display.map((row) => {
              const isGhost = row === ghost;
              const isSecret = !!row.secret;
              const set = (patch: Partial<T>) => (isGhost ? addFromGhost(patch) : update(row.id, patch));
              const picks = editable && !isSecret && row.key ? valueSuggestions?.(row.key) : undefined;
              return (
                <tr key={row.id} className={cn("group border-b last:border-b-0", toggles && !row.enabled && !isGhost && "text-muted-foreground")}>
                  {toggles && (
                    <td className="px-2 align-middle">
                      {!isGhost && (
                        <Checkbox
                          checked={row.enabled}
                          disabled={!editable}
                          aria-label="Enabled"
                          onCheckedChange={(v) => update(row.id, { enabled: !!v } as Partial<T>)}
                        />
                      )}
                    </td>
                  )}
                  <td className={cn("p-0", toggles && "border-l")}>
                    {fixedKeys || !editable ? (
                      <div className="truncate px-2.5 py-1.5 font-mono text-[12.5px]" title={row.key}>
                        {row.key}
                      </div>
                    ) : (
                      <VarInput
                        bare
                        size="md"
                        vars={vars}
                        value={row.key}
                        placeholder={isGhost ? `Add ${keyPlaceholder.toLowerCase()}` : keyPlaceholder}
                        onValueChange={(v) => set({ key: v } as Partial<T>)}
                        list={keySuggestions ? listId : undefined}
                        aria-label={keyPlaceholder}
                      />
                    )}
                  </td>
                  <td className="border-l p-0">
                    {!editable ? (
                      <div className="px-2.5 py-1.5 font-mono text-[12.5px]">{isSecret ? "••••••••" : <ResolvedValue value={row.value} vars={vars} />}</div>
                    ) : (
                      <div className="flex items-center">
                        <VarInput
                          bare
                          size="md"
                          vars={vars}
                          value={row.value}
                          masked={isSecret && !revealed[row.id]}
                          placeholder={picks && !row.value ? "Choose or type a value" : ""}
                          onValueChange={(v) => set({ value: v } as Partial<T>)}
                          aria-label={valuePlaceholder}
                          className="flex-1"
                        />
                        {picks && <ValuePicker name={row.key} values={picks} current={row.value} onPick={(v) => set({ value: v } as Partial<T>)} />}
                      </div>
                    )}
                  </td>
                  {descriptions && (
                    <td className="border-l p-0">
                      {editable ? (
                        <input
                          aria-label="Description"
                          className="h-8 w-full bg-transparent px-2.5 text-xs text-muted-foreground outline-none focus:bg-muted/40"
                          value={row.description ?? ""}
                          placeholder={isGhost ? "Description" : ""}
                          onChange={(e) => set({ description: e.target.value } as Partial<T>)}
                        />
                      ) : (
                        <div className="truncate px-2.5 py-1.5 text-xs text-muted-foreground" title={row.description}>
                          {row.description}
                        </div>
                      )}
                    </td>
                  )}
                  <td className="border-l px-1 text-right">
                    {!isGhost && (
                      <div className="flex items-center justify-end gap-0.5">
                        {rowActions?.(row)}
                        {showGenerate && (
                          <GenerateButton
                            target={row.key}
                            onGenerate={(text) => update(row.id, { value: text } as Partial<T>)}
                            className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100"
                          />
                        )}
                        {secrets && editable && (
                          <>
                            {isSecret && (
                              <Button
                                size="icon-xs"
                                variant="ghost"
                                aria-label={revealed[row.id] ? "Hide value" : "Show value"}
                                onClick={() => setRevealed((r) => ({ ...r, [row.id]: !r[row.id] }))}
                              >
                                {revealed[row.id] ? <EyeOff /> : <Eye />}
                              </Button>
                            )}
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <Button
                                  size="icon-xs"
                                  variant="ghost"
                                  aria-label="Toggle secret"
                                  className={cn(
                                    isSecret ? "text-primary" : "text-muted-foreground opacity-0 group-hover:opacity-100 focus-visible:opacity-100",
                                  )}
                                  onClick={() => update(row.id, { secret: !isSecret } as Partial<T>)}
                                >
                                  <KeyRound />
                                </Button>
                              </TooltipTrigger>
                              <TooltipContent>{isSecret ? "Secret (masked)" : "Mark as secret"}</TooltipContent>
                            </Tooltip>
                          </>
                        )}
                        {editable && !fixedKeys && (
                          <Button
                            size="icon-xs"
                            variant="ghost"
                            aria-label="Delete row"
                            className="text-muted-foreground opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                            onClick={() => remove(row.id)}
                          >
                            <Trash2 />
                          </Button>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
