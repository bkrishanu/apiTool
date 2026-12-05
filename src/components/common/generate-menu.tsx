"use client";

import * as React from "react";
import { Globe, RotateCcw, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from "@/components/ui/command";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { DEFAULT_COUNTER, FIXED_GENERATOR_KINDS, generator, GENERATOR_KINDS, isUtcZone, localTimeZone, timeZones, type GeneratorKind } from "@/lib/variables";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/store/workspace";

export type GenerateMode = "fixed" | "dynamic";

/** The time zone generated date-times use (UTC unless changed in a Generate menu); remembered in settings. */
export function useGenerateTimeZone(): [string, (tz: string) => void] {
  const tz = useWorkspace((s) => s.settings.generateTimeZone) || "UTC";
  const update = useWorkspace((s) => s.updateSettings);
  return [tz, React.useCallback((generateTimeZone: string) => update({ generateTimeZone }), [update])];
}

/** The text a generator writes: a value made now, or a {{$variable}} that makes a new one on every send. */
export function generatedText(kind: GeneratorKind, mode: GenerateMode, timeZone?: string): string {
  const g = generator(kind, timeZone);
  return mode === "fixed" ? g.make() : `{{${g.variable}}}`;
}

/** UTC, the browser's own zone, then the rest A–Z: the order the time zone pickers list them in. */
export function useTimeZoneOptions() {
  return React.useMemo(() => {
    const local = localTimeZone();
    const rest = timeZones().filter((z) => z !== "UTC" && z !== local);
    return { local: isUtcZone(local) ? undefined : local, rest };
  }, []);
}

/** The value the next send gives {{$counter}}, and a reset back to 1. */
export function useCounter(name = DEFAULT_COUNTER): { next: number; reset: () => void } {
  const last = useWorkspace((s) => s.counters[name] ?? 0);
  const resetCounter = useWorkspace((s) => s.resetCounter);
  return { next: last + 1, reset: React.useCallback(() => resetCounter(name), [resetCounter, name]) };
}

const normalizeZone = (s: string) => s.toLowerCase().replace(/[_\s]+/g, " ");
/** Plain "contains" matching (fuzzy matching finds too many zones); "new york" finds America/New_York. */
const matchZone = (value: string, search: string) => (normalizeZone(value).includes(normalizeZone(search.trim())) ? 1 : 0);

/**
 * Searchable list of time zones: type part of a name ("kolkata", "new_york", "paris") to narrow it.
 * Used in the Generate menus and the body Generate popover.
 */
export function TimeZoneSearch({ value, onChange, autoFocus }: { value: string; onChange: (tz: string) => void; autoFocus?: boolean }) {
  const { local, rest } = useTimeZoneOptions();
  const item = (tz: string, label = tz) => (
    <CommandItem key={tz} value={tz} data-checked={tz === value} onSelect={() => onChange(tz)} className="text-xs">
      <span className="truncate">{label}</span>
    </CommandItem>
  );
  return (
    <Command
      filter={matchZone}
      // keep the surrounding menu from treating typed letters / arrows as its own shortcuts
      onKeyDown={(e) => {
        if (e.key !== "Escape") e.stopPropagation();
      }}
    >
      <CommandInput autoFocus={autoFocus} placeholder="Search time zones" aria-label="Search time zones" className="text-xs" />
      <CommandList className="max-h-64">
        <CommandEmpty className="py-4 text-center text-xs text-muted-foreground">No time zone matches.</CommandEmpty>
        <CommandGroup>
          {item("UTC")}
          {local && item(local, `${local} (this device)`)}
        </CommandGroup>
        <CommandSeparator />
        <CommandGroup>{rest.map((tz) => item(tz))}</CommandGroup>
      </CommandList>
    </Command>
  );
}

/** Submenu to pick the time zone, with a search box; picking one keeps the menu open so the time can be generated next. */
function TimeZoneSub({ value, onChange }: { value: string; onChange: (tz: string) => void }) {
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger className="text-xs" aria-label={`Time zone: ${value}`}>
        <Globe className="text-muted-foreground" />
        Time zone
        <span className="ml-auto max-w-40 truncate pl-4 font-mono text-[11px] text-muted-foreground">{value}</span>
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="w-64 p-0">
        <TimeZoneSearch value={value} onChange={onChange} autoFocus />
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

/** The menu items: the time zone, one group of fixed values, one of dynamic variables. */
export function GenerateItems({ onPick }: { onPick: (kind: GeneratorKind, mode: GenerateMode, timeZone: string) => void }) {
  const [tz, setTz] = useGenerateTimeZone();
  const counter = useCounter();
  return (
    <>
      <TimeZoneSub value={tz} onChange={setTz} />
      <DropdownMenuSeparator />
      <DropdownMenuLabel className="text-[11px] font-normal text-muted-foreground">Fixed value (generated now)</DropdownMenuLabel>
      {FIXED_GENERATOR_KINDS.map((k) => {
        const g = generator(k, tz);
        return (
          <DropdownMenuItem key={`f-${k}`} onSelect={() => onPick(k, "fixed", tz)} className="justify-between gap-6">
            <span className="truncate">{g.label}</span>
            <span className="shrink-0 font-mono text-[11px] text-muted-foreground">{g.example}</span>
          </DropdownMenuItem>
        );
      })}
      <DropdownMenuSeparator />
      <DropdownMenuLabel className="text-[11px] font-normal text-muted-foreground">New value on every send</DropdownMenuLabel>
      {GENERATOR_KINDS.map((k) => {
        const g = generator(k, tz);
        return (
          <DropdownMenuItem key={`d-${k}`} onSelect={() => onPick(k, "dynamic", tz)} className="justify-between gap-6">
            <span className="truncate">{g.label}</span>
            <span className="var-token shrink-0 font-mono text-[11px]" data-state="dynamic">{`{{${g.variable}}}`}</span>
          </DropdownMenuItem>
        );
      })}
      <DropdownMenuItem
        onSelect={(e) => {
          e.preventDefault();
          counter.reset();
        }}
        disabled={counter.next === 1}
        className="justify-between gap-6 text-xs"
      >
        <span className="flex items-center gap-2">
          <RotateCcw className="text-muted-foreground" />
          Reset counter
        </span>
        <span className="shrink-0 text-[11px] text-muted-foreground">next send: {counter.next}</span>
      </DropdownMenuItem>
    </>
  );
}

/** Small per-row button: generate a date-time (UTC or a chosen time zone), epoch time, UUID or counter for that row's value. */
export function GenerateButton({ target, onGenerate, className }: { target: string; onGenerate: (text: string) => void; className?: string }) {
  const label = `Generate value for ${target || "this row"}`;
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button size="icon-xs" variant="ghost" aria-label={label} className={cn("text-muted-foreground", className)}>
              <Sparkles />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>Generate date-time / epoch / UUID / counter</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="w-96">
        <DropdownMenuLabel className="truncate text-xs">
          Generate for <code className="font-mono">{target || "this row"}</code>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <GenerateItems onPick={(k, m, tz) => onGenerate(generatedText(k, m, tz))} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
