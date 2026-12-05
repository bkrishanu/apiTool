"use client";

import * as React from "react";
import { cn } from "@/lib/utils";
import { Floating, type FloatingAnchor } from "./floating";
import { counterName, DYNAMIC_VARIABLES, findVariables, interpolate, isDynamic, maskValue, peekCounter, varState, type VarMap } from "@/lib/variables";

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
  const [hover, setHover] = React.useState<{ name: string; anchor: FloatingAnchor } | null>(null);
  const [suggest, setSuggest] = React.useState<{ query: string; start: number; index: number; anchor: FloatingAnchor } | null>(null);

  // floating layers are positioned once; close them when anything scrolls or resizes
  React.useEffect(() => {
    if (!hover && !suggest) return;
    const close = () => {
      setHover(null);
      setSuggest(null);
    };
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [hover, suggest]);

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
    if (!m) return setSuggest(null);
    const rect = el.getBoundingClientRect();
    setSuggest({ query: m[1], start: caret - m[1].length, index: 0, anchor: { left: rect.left, top: rect.top, bottom: rect.bottom } });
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
        if (hover?.name !== m.name) {
          setHover({ name: m.name, anchor: { left: rect.left + Math.max(0, start - el.scrollLeft + padLeft), top: rect.top, bottom: rect.bottom } });
        }
        return;
      }
    }
    setHover(null);
  };

  const sizeCls = SIZE[size];
  // read-only fields look read-only: muted, no focus ring
  const readOnlyCls = "read-only:cursor-default read-only:focus-visible:ring-0 read-only:focus-visible:border-input";
  const frame = bare
    ? "rounded-none border-0 bg-transparent focus-visible:bg-muted/40"
    : cn(
        "rounded-md border border-input bg-background dark:bg-input/30 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40",
        "read-only:bg-muted/50",
        readOnlyCls,
      );
  // The highlighted variant paints its text in an overlay *behind* a transparent input, so the
  // background must sit on the wrapper — an opaque input background would hide the text.
  const overlayFrame = bare
    ? "rounded-none border-0"
    : cn("rounded-md border border-input focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40", readOnlyCls);
  const wrapperBg = bare
    ? "has-[input:focus-visible:not(:read-only)]:bg-muted/40"
    : "rounded-md bg-background has-[input:read-only]:bg-muted/50 dark:bg-input/30";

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
  // Only fields that contain {{variables}} use the highlight overlay (transparent input text over
  // coloured spans). Plain values render as an ordinary input. Same element either way, so focus
  // and the caret are never lost when typing "{{".
  const highlight = matches.length > 0;

  return (
    <div className={cn("relative min-w-0", wrapperBg, className)}>
      <div
        ref={overlayRef}
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-0 flex items-center overflow-hidden whitespace-pre font-mono",
          sizeCls,
          bare ? "border-0" : "border border-transparent",
          !highlight && "invisible",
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
                  const state = varState(m.name, vars);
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
          "relative w-full min-w-0 cursor-text bg-transparent font-mono caret-foreground outline-none transition-colors placeholder:text-muted-foreground/70",
          highlight ? "text-transparent selection:bg-primary/25 selection:text-foreground" : "text-foreground",
          sizeCls,
          overlayFrame,
          bare && "bg-transparent",
        )}
        {...rest}
      />
      {hover && (
        <Floating anchor={hover.anchor} className="max-w-80 px-2.5 py-1.5 text-xs shadow-md">
          <div className="font-mono font-medium">{hover.name}</div>
          {counterName(hover.name) !== undefined ? (
            <div className="text-muted-foreground">
              Counter, up by one on every send. Next send: {peekCounter(counterName(hover.name)!)}. Reset it from a Generate menu.
            </div>
          ) : isDynamic(hover.name) ? (
            <div className="text-muted-foreground">Dynamic value, generated on send</div>
          ) : entry ? (
            <>
              <div className="mt-0.5 break-all font-mono text-foreground/80">
                {entry.secret ? maskValue(entry.value) : entry.value || <em className="text-muted-foreground">empty</em>}
              </div>
              <div className="mt-0.5 flex items-center gap-1.5 text-muted-foreground">
                <span className="var-token size-2 rounded-full p-0!" data-state={entry.kind} style={{ background: "currentColor" }} />
                {entry.scope}
              </div>
            </>
          ) : (
            <div className="text-destructive">Not defined in the active environment, collection or globals</div>
          )}
        </Floating>
      )}
      {suggest && suggestions.length > 0 && (
        <Floating anchor={suggest.anchor} interactive className="max-h-64 min-w-56 overflow-auto py-1 text-xs">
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
        </Floating>
      )}
    </div>
  );
});

/**
 * Read-only value with {{variables}} highlighted and the resolved value shown next to it.
 * Secret variables are masked; unknown ones are flagged.
 */
export function ResolvedValue({ value, vars, className }: { value: string; vars: VarMap; className?: string }) {
  const matches = findVariables(value);
  if (!matches.length) {
    return (
      <span className={cn("block truncate", className)} title={value}>
        {value}
      </span>
    );
  }
  const parts: React.ReactNode[] = [];
  let last = 0;
  matches.forEach((m, i) => {
    if (m.start > last) parts.push(value.slice(last, m.start));
    const state = varState(m.name, vars);
    parts.push(
      <span key={i} className="var-token" data-state={state}>
        {value.slice(m.start, m.end)}
      </span>,
    );
    last = m.end;
  });
  if (last < value.length) parts.push(value.slice(last));

  const unresolved = matches.filter((m) => !isDynamic(m.name) && !vars.has(m.name)).map((m) => m.name);
  const resolved = interpolate(value, vars, { secretReplacer: (n) => maskValue(vars.get(n)?.value ?? "x"), keepDynamic: true });
  const title = unresolved.length ? `Not set: ${unresolved.join(", ")}` : resolved;
  return (
    <span className={cn("flex min-w-0 items-center gap-2", className)} title={title}>
      <span className="shrink-0 whitespace-pre">{parts}</span>
      <span className="shrink-0 text-muted-foreground">→</span>
      {unresolved.length ? (
        <span className="truncate text-destructive">not set</span>
      ) : (
        <span className="truncate text-foreground/80">{resolved || <em className="text-muted-foreground">empty</em>}</span>
      )}
    </span>
  );
}
