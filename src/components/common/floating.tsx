"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";

export interface FloatingAnchor {
  /** Preferred left edge (viewport px). */
  left: number;
  /** Top / bottom of the anchor element (viewport px). */
  top: number;
  bottom: number;
}

/** Marks elements rendered by <Floating>; dialogs ignore pointer-downs inside them. */
export const FLOATING_ATTR = "data-floating-layer";

export function isInsideFloating(target: EventTarget | null): boolean {
  return target instanceof Element && !!target.closest(`[${FLOATING_ATTR}]`);
}

/**
 * A small layer rendered into <body> with fixed positioning, so tables, scroll areas and dialogs
 * can't clip it. Placed below the anchor, flipped above when there is no room, kept inside the viewport.
 */
export function Floating({
  anchor,
  children,
  className,
  interactive = false,
}: {
  anchor: FloatingAnchor;
  children: React.ReactNode;
  className?: string;
  interactive?: boolean;
}) {
  const ref = React.useRef<HTMLDivElement>(null);

  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const gap = 4;
    const margin = 8;
    const { offsetWidth: w, offsetHeight: h } = el;
    const left = Math.min(Math.max(margin, anchor.left), window.innerWidth - w - margin);
    let top = anchor.bottom + gap;
    if (top + h > window.innerHeight - margin && anchor.top - gap - h > margin) top = anchor.top - gap - h;
    el.style.left = `${Math.max(margin, left)}px`;
    el.style.top = `${top}px`;
    el.style.visibility = "visible";
  });

  return createPortal(
    <div
      ref={ref}
      {...{ [FLOATING_ATTR]: "" }}
      // modal dialogs set pointer-events:none on <body>; menus inside this layer must stay clickable
      style={{ position: "fixed", left: 0, top: 0, visibility: "hidden", pointerEvents: interactive ? "auto" : "none" }}
      className={cn("z-[100] rounded-md border bg-popover text-popover-foreground shadow-lg", className)}
    >
      {children}
    </div>,
    document.body,
  );
}
