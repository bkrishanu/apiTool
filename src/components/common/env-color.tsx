"use client";

import { Check, Palette } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ENV_COLOR_KEYS, ENV_COLORS, envColorValue } from "@/lib/env-colors";
import { cn } from "@/lib/utils";

/** A round swatch in the environment's colour (an empty ring when it has none). */
export function EnvColorDot({ color, className }: { color?: string; className?: string }) {
  const value = envColorValue(color);
  return (
    <span
      aria-hidden
      className={cn("inline-block size-2.5 shrink-0 rounded-full", !value && "border border-muted-foreground/50", className)}
      style={value ? { background: value } : undefined}
    />
  );
}

export function EnvColorSwatches({ value, onChange }: { value?: string; onChange: (color: string | undefined) => void }) {
  return (
    <div role="radiogroup" aria-label="Environment colour" className="flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        role="radio"
        aria-checked={!value}
        aria-label="No colour"
        title="No colour"
        onClick={() => onChange(undefined)}
        className={cn(
          "relative flex size-6 items-center justify-center rounded-full border border-dashed border-muted-foreground/60 outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
          !value && "ring-2 ring-foreground/70 ring-offset-1 ring-offset-background",
        )}
      >
        <span className="h-px w-3.5 rotate-45 bg-muted-foreground" />
      </button>
      {ENV_COLOR_KEYS.map((key) => (
        <button
          key={key}
          type="button"
          role="radio"
          aria-checked={value === key}
          aria-label={ENV_COLORS[key].label}
          title={ENV_COLORS[key].label}
          onClick={() => onChange(key)}
          className={cn(
            "flex size-6 items-center justify-center rounded-full text-white outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
            value === key && "ring-2 ring-foreground/70 ring-offset-1 ring-offset-background",
          )}
          style={{ background: ENV_COLORS[key].value }}
        >
          {value === key && <Check className="size-3.5" />}
        </button>
      ))}
    </div>
  );
}

/** Small button that opens the swatches. */
export function EnvColorPicker({ value, onChange, className }: { value?: string; onChange: (color: string | undefined) => void; className?: string }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className={cn("gap-1.5", className)} aria-label="Environment colour">
          {value ? <EnvColorDot color={value} className="size-3" /> : <Palette className="text-muted-foreground" />}
          <span className="text-xs">Colour</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto p-3">
        <p className="mb-2 text-xs text-muted-foreground">Shown in the top bar while this environment is active.</p>
        <EnvColorSwatches value={value} onChange={onChange} />
      </PopoverContent>
    </Popover>
  );
}
