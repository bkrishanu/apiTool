import * as React from "react";
import { cn } from "@/lib/utils";

/** Minimal, safe Markdown renderer (no HTML injection): paragraphs, lists, quotes, `code`, **bold**, _em_, [links](url). */
function inline(text: string, keyBase: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  const re = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\[[^\]]+\]\((https?:\/\/[^)\s]+)\))|(https?:\/\/[^\s)]+)/g;
  let last = 0;
  let i = 0;
  for (const m of text.matchAll(re)) {
    const idx = m.index ?? 0;
    if (idx > last) out.push(text.slice(last, idx));
    const k = `${keyBase}-${i++}`;
    if (m[1])
      out.push(
        <code key={k} className="rounded bg-muted px-1 py-px font-mono text-[0.92em]">
          {m[1].slice(1, -1)}
        </code>,
      );
    else if (m[2]) out.push(<strong key={k}>{m[2].slice(2, -2)}</strong>);
    else if (m[3]) {
      const label = m[3].slice(1, m[3].indexOf("]"));
      out.push(
        <a key={k} href={m[4]} target="_blank" rel="noreferrer noopener" className="text-primary underline-offset-2 hover:underline">
          {label}
        </a>,
      );
    } else if (m[5]) {
      out.push(
        <a key={k} href={m[5]} target="_blank" rel="noreferrer noopener" className="break-all text-primary underline-offset-2 hover:underline">
          {m[5]}
        </a>,
      );
    }
    last = idx + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function Markdown({ source, className }: { source: string; className?: string }) {
  const blocks = source.replace(/\r\n/g, "\n").split(/\n{2,}/);
  return (
    <div className={cn("space-y-2.5 text-[13px] leading-relaxed", className)}>
      {blocks.map((block, bi) => {
        const lines = block.split("\n");
        if (lines.every((l) => /^\s*[-*]\s+/.test(l) || !l.trim())) {
          return (
            <ul key={bi} className="list-disc space-y-1 pl-5">
              {lines
                .filter((l) => l.trim())
                .map((l, li) => (
                  <li key={li}>{inline(l.replace(/^\s*[-*]\s+/, ""), `${bi}-${li}`)}</li>
                ))}
            </ul>
          );
        }
        if (lines.every((l) => l.startsWith(">"))) {
          return (
            <blockquote key={bi} className="border-l-2 border-primary/50 bg-muted/40 py-1.5 pr-2 pl-3 text-muted-foreground">
              {inline(lines.map((l) => l.replace(/^>\s?/, "")).join(" "), `${bi}`)}
            </blockquote>
          );
        }
        const heading = block.match(/^(#{1,4})\s+(.*)$/);
        if (heading)
          return (
            <p key={bi} className="font-semibold">
              {inline(heading[2], `${bi}`)}
            </p>
          );
        return (
          <p key={bi} className="whitespace-pre-wrap">
            {inline(block, `${bi}`)}
          </p>
        );
      })}
    </div>
  );
}
