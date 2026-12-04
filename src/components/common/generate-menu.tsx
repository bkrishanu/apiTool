"use client";

import * as React from "react";
import { Globe, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { generator, GENERATOR_KINDS, isUtcZone, localTimeZone, timeZones, type GeneratorKind } from "@/lib/variables";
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

/** Submenu to pick the time zone; picking one keeps the menu open so the time can be generated next. */
function TimeZoneSub({ value, onChange }: { value: string; onChange: (tz: string) => void }) {
  const { local, rest } = useTimeZoneOptions();
  const item = (tz: string, label = tz) => (
    <DropdownMenuRadioItem key={tz} value={tz} onSelect={(e) => e.preventDefault()} className="text-xs">
      {label}
    </DropdownMenuRadioItem>
  );
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger className="text-xs" aria-label={`Time zone: ${value}`}>
        <Globe className="text-muted-foreground" />
        Time zone
        <span className="ml-auto max-w-40 truncate pl-4 font-mono text-[11px] text-muted-foreground">{value}</span>
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="max-h-80 w-64 overflow-y-auto">
        <DropdownMenuRadioGroup value={value} onValueChange={onChange}>
          {item("UTC")}
          {local && item(local, `${local} (this device)`)}
          <DropdownMenuSeparator />
          {rest.map((tz) => item(tz))}
        </DropdownMenuRadioGroup>
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

/** The menu items: the time zone, one group of fixed values, one of dynamic variables. */
export function GenerateItems({ onPick }: { onPick: (kind: GeneratorKind, mode: GenerateMode, timeZone: string) => void }) {
  const [tz, setTz] = useGenerateTimeZone();
  return (
    <>
      <TimeZoneSub value={tz} onChange={setTz} />
      <DropdownMenuSeparator />
      <DropdownMenuLabel className="text-[11px] font-normal text-muted-foreground">Fixed value (generated now)</DropdownMenuLabel>
      {GENERATOR_KINDS.map((k) => {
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
    </>
  );
}

/** Small per-row button: generate a date-time (UTC or a chosen time zone), epoch time or UUID for that row's value. */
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
        <TooltipContent>Generate date-time / epoch / UUID</TooltipContent>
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
