"use client";

import * as React from "react";
import { Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { GENERATOR_KINDS, GENERATORS, type GeneratorKind } from "@/lib/variables";
import { cn } from "@/lib/utils";

export type GenerateMode = "fixed" | "dynamic";

/** The text a generator writes: a value made now, or a {{$variable}} that makes a new one on every send. */
export function generatedText(kind: GeneratorKind, mode: GenerateMode): string {
  return mode === "fixed" ? GENERATORS[kind].make() : `{{${GENERATORS[kind].variable}}}`;
}

/** The menu items: one group of fixed values, one of dynamic variables. */
export function GenerateItems({ onPick }: { onPick: (kind: GeneratorKind, mode: GenerateMode) => void }) {
  return (
    <>
      <DropdownMenuLabel className="text-[11px] font-normal text-muted-foreground">Fixed value (generated now)</DropdownMenuLabel>
      {GENERATOR_KINDS.map((k) => (
        <DropdownMenuItem key={`f-${k}`} onSelect={() => onPick(k, "fixed")} className="justify-between gap-6">
          <span>{GENERATORS[k].label}</span>
          <span className="font-mono text-[11px] text-muted-foreground">{GENERATORS[k].example}</span>
        </DropdownMenuItem>
      ))}
      <DropdownMenuSeparator />
      <DropdownMenuLabel className="text-[11px] font-normal text-muted-foreground">New value on every send</DropdownMenuLabel>
      {GENERATOR_KINDS.map((k) => (
        <DropdownMenuItem key={`d-${k}`} onSelect={() => onPick(k, "dynamic")} className="justify-between gap-6">
          <span>{GENERATORS[k].label}</span>
          <span className="var-token font-mono text-[11px]" data-state="dynamic">{`{{${GENERATORS[k].variable}}}`}</span>
        </DropdownMenuItem>
      ))}
    </>
  );
}

/** Small per-row button: generate a UTC time, epoch time or UUID for that row's value. */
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
        <TooltipContent>Generate UTC time / epoch / UUID</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="w-80">
        <DropdownMenuLabel className="truncate text-xs">
          Generate for <code className="font-mono">{target || "this row"}</code>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <GenerateItems onPick={(k, m) => onGenerate(generatedText(k, m))} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
