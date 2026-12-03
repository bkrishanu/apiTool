import { cn } from "@/lib/utils";

const COLORS: Record<string, string> = {
  GET: "text-method-get",
  POST: "text-method-post",
  PUT: "text-method-put",
  PATCH: "text-method-patch",
  DELETE: "text-method-delete",
};

const SHORT: Record<string, string> = { DELETE: "DEL", OPTIONS: "OPT", PATCH: "PATCH" };

export function methodColor(method: string): string {
  return COLORS[method.toUpperCase()] ?? "text-method-other";
}

export function MethodBadge({ method, short, className }: { method: string; short?: boolean; className?: string }) {
  const m = method.toUpperCase();
  return <span className={cn("font-mono text-[10.5px] font-semibold tracking-tight", methodColor(m), className)}>{short ? (SHORT[m] ?? m) : m}</span>;
}
