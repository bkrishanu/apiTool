"use client";

import * as React from "react";
import { cn } from "@/lib/utils";
import { DYNAMIC_VARIABLES, findVariables, isDynamic, maskValue, type VarMap } from "@/lib/variables";

type BaseProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange" | "value" | "size">;

export interface VarInputProps extends BaseProps {
  value: string;
  onValueChange: (value: string) => void;
  vars: VarMap;
  /** Render as a password field (no highlighting, so the secret is never painted). */
  masked?: boolean;
  /** Visual size. */
  size?: "sm" | "md" | "lg";
  /** Borderless variant for table cells. */
  bare?: boolean;
}

let measureCanvas: HTMLCanvasElement | null = null;
function measure(text: string, font: string): number {
  measureCanvas ??= document.createElement("canvas");
  const ctx = measureCanvas.getContext("2d")!;
  ctx.font = font;
  return ctx.measureText(text).width;
}

const SIZE: Record<NonNullable<VarInputProps["size"]>, string> = {
  sm: "h-7 text-xs px-2",
  md: "h-8 text-[13px] px-2.5",
  lg: "h-9 text-sm px-3",
};

export const VarInput = React.forwardRef<HTMLInputElement, VarInputProps>(function VarInput(
  { value, onValueChange, vars, masked, size = "md", bare, className, onKeyDown, onBlur, onScroll, ...rest },
  forwardedRef,
) {
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const overlayRef = React.useRef<HTMLDivElement>(null);
  const [hover, setHover] = React.useState<{ name: string; left: number } | null>(null);
  const [suggest, setSuggest] = React.useState<{ query: string; start: number; index: number } | null>(null);

  const setRefs = (el: HTMLInputElement | null) => {
    inputRef.current = el;
    if (typeof forwardedRef === "function") forwardedRef(el);
    else if (forwardedRef) forwardedRef.current = el;
  };

  const syncScroll = React.useCallback(() => {
    if (overlayRef.current && inputRef.current) overlayRef.current.scrollLeft = inputRef.current.scrollLeft;
  }, []);
  React.useLayoutEffect(syncScroll, [value, syncScroll]);

  const matches = React.useMemo(() => findVariables(value), [value]);

  const suggestions = React.useMemo(() => {
    if (!suggest) return [];
    const q = suggest.query.toLowerCase();
    const names = [...new Set([...vars.keys(), ...DYNAMIC_VARIABLES])];
    return names.filter((n) => n.toLowerCase().includes(q)).slice(0, 8);
  }, [suggest, vars]);

  const updateSuggest = (el: HTMLInputElement) => {
    const caret = el.selectionStart ?? el.value.length;
    const m = el.value.slice(0, caret).match(/\{\{([^{}\s]*)$/);
    setSuggest(m ? { query: m[1], start: caret - m[1].length, index: 0 } : null);
  };

  const applySuggestion = (name: string) => {
    const el = inputRef.current;
    if (!el || !suggest) return;
    const caret = el.selectionStart ?? value.length;
    const after = value.slice(caret);
    const closing = after.startsWith("}}") ? "" : "}}";
    const next = value.slice(0, suggest.start) + name + closing + after;
    onValueChange(next);
    setSuggest(null);
    const pos = suggest.start + name.length + 2;
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(pos, pos);
    });
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLInputElement>) => {
    if (!matches.length || masked) return;
    const el = e.currentTarget;
    const style = getComputedStyle(el);
    const font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const padLeft = parseFloat(style.paddingLeft);
    const rect = el.getBoundingClientRect();
    const x = e.clientX - rect.left - padLeft + el.scrollLeft;
    for (const m of matches) {
      const start = measure(value.slice(0, m.start), font);
      const end = measure(value.slice(0, m.end), font);
      if (x >= start && x <= end) {
        setHover({ name: m.name, left: Math.max(0, start - el.scrollLeft + padLeft) });
        return;
      }
    }
    setHover(null);
  };

  const sizeCls = SIZE[size];
  const frame = bare
    ? "rounded-none border-0 bg-transparent focus-visible:bg-muted/40"
    : "rounded-md border border-input bg-background dark:bg-input/30 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40";

  if (masked) {
    return (
      <input
        ref={setRefs}
        type="password"
        autoComplete="off"
        spellCheck={false}
        value={value}
        onChange={(e) => onValueChange(e.target.value)}
        onKeyDown={onKeyDown}
        onBlur={onBlur}
        className={cn("w-full min-w-0 font-mono outline-none transition-colors placeholder:text-muted-foreground/70", sizeCls, frame, className)}
        {...rest}
      />
    );
  }

  const entry = hover ? vars.get(hover.name) : undefined;

  return (
    <div className={cn("relative min-w-0", className)}>
      <div
        ref={overlayRef}
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-0 flex items-center overflow-hidden whitespace-pre font-mono",
          sizeCls,
          bare ? "border-0" : "border border-transparent",
        )}
      >
        <span>
          {matches.length === 0
            ? value
            : (() => {
                const out: React.ReactNode[] = [];
                let last = 0;
                matches.forEach((m, i) => {
                  if (m.start > last) out.push(value.slice(last, m.start));
                  const state = isDynamic(m.name) ? "dynamic" : vars.has(m.name) ? "resolved" : "unresolved";
                  out.push(
                    <span key={i} className="var-token" data-state={state}>
                      {value.slice(m.start, m.end)}
                    </span>,
                  );
                  last = m.end;
                });
                if (last < value.length) out.push(value.slice(last));
                return out;
              })()}
        </span>
      </div>
      <input
        ref={setRefs}
        spellCheck={false}
        autoComplete="off"
        value={value}
        onChange={(e) => {
          onValueChange(e.target.value);
          updateSuggest(e.target);
        }}
        onScroll={(e) => {
          syncScroll();
          onScroll?.(e);
        }}
        onSelect={syncScroll}
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHover(null)}
        onBlur={(e) => {
          setTimeout(() => setSuggest(null), 120);
          onBlur?.(e);
        }}
        onKeyDown={(e) => {
          if (suggest && suggestions.length) {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setSuggest({ ...suggest, index: (suggest.index + 1) % suggestions.length });
              return;
            }
            if (e.key === "ArrowUp") {
              e.preventDefault();
              setSuggest({ ...suggest, index: (suggest.index - 1 + suggestions.length) % suggestions.length });
              return;
            }
            if (e.key === "Enter" || e.key === "Tab") {
              e.preventDefault();
              applySuggestion(suggestions[suggest.index]);
              return;
            }
            if (e.key === "Escape") {
              e.preventDefault();
              setSuggest(null);
              return;
            }
          }
          onKeyDown?.(e);
        }}
        className={cn(
          "relative w-full min-w-0 bg-transparent font-mono text-transparent caret-foreground outline-none transition-colors placeholder:text-muted-foreground/70 selection:bg-primary/25 selection:text-foreground",
          sizeCls,
          frame,
          bare && "bg-transparent",
        )}
        {...rest}
      />
      {hover && (
        <div
          className="pointer-events-none absolute top-full z-50 mt-1 max-w-80 rounded-md border bg-popover px-2.5 py-1.5 text-xs shadow-md"
          style={{ left: hover.left }}
        >
          <div className="font-mono font-medium">{hover.name}</div>
          {isDynamic(hover.name) ? (
            <div className="text-muted-foreground">Dynamic value, generated on send</div>
          ) : entry ? (
            <>
              <div className="mt-0.5 break-all font-mono text-foreground/80">
                {entry.secret ? maskValue(entry.value) : entry.value || <em className="text-muted-foreground">empty</em>}
              </div>
              <div className="mt-0.5 text-muted-foreground">{entry.scope}</div>
            </>
          ) : (
            <div className="text-destructive">Not defined in the active environment, collection or globals</div>
          )}
        </div>
      )}
      {suggest && suggestions.length > 0 && (
        <div className="absolute top-full left-0 z-50 mt-1 min-w-56 overflow-hidden rounded-md border bg-popover py-1 text-xs shadow-lg">
          {suggestions.map((name, i) => {
            const v = vars.get(name);
            return (
              <button
                key={name}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  applySuggestion(name);
                }}
                className={cn("flex w-full items-center justify-between gap-4 px-2.5 py-1 text-left font-mono", i === suggest.index && "bg-accent")}
              >
                <span>{name}</span>
                <span className="max-w-40 truncate text-muted-foreground">{isDynamic(name) ? "dynamic" : v?.secret ? maskValue(v.value) : v?.value}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
});
