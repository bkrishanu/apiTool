import type { Variable } from "./types";

export const VAR_PATTERN = /\{\{\s*([^{}\s]+?)\s*\}\}/g;

export interface VarMatch {
  name: string;
  start: number;
  end: number;
}

export function findVariables(input: string): VarMatch[] {
  const out: VarMatch[] = [];
  for (const m of input.matchAll(VAR_PATTERN)) {
    out.push({ name: m[1], start: m.index ?? 0, end: (m.index ?? 0) + m[0].length });
  }
  return out;
}

export interface VarEntry {
  value: string;
  secret: boolean;
  scope: string;
}

export type VarMap = Map<string, VarEntry>;

export interface VarLayer {
  scope: string;
  variables: Variable[] | undefined;
}

/**
 * Build a variable map. Layers are listed from LOWEST to HIGHEST precedence,
 * e.g. [globals, collection, environment] — later layers win.
 */
export function buildVarMap(layers: VarLayer[]): VarMap {
  const map: VarMap = new Map();
  for (const layer of layers) {
    for (const v of layer.variables ?? []) {
      if (!v.enabled || !v.key) continue;
      map.set(v.key, { value: v.value, secret: !!v.secret, scope: layer.scope });
    }
  }
  return map;
}

const DYNAMIC: Record<string, () => string> = {
  $guid: () => crypto.randomUUID(),
  $randomUUID: () => crypto.randomUUID(),
  $timestamp: () => String(Math.floor(Date.now() / 1000)),
  $isoTimestamp: () => new Date().toISOString(),
  $randomInt: () => String(Math.floor(Math.random() * 1001)),
};

export const DYNAMIC_VARIABLES = Object.keys(DYNAMIC);

export function isDynamic(name: string): boolean {
  return name in DYNAMIC;
}

export interface InterpolateOptions {
  /** Replace secret values with this function's output (used for masking). */
  secretReplacer?: (name: string) => string;
  /** Do not resolve dynamic ($guid…) variables. */
  keepDynamic?: boolean;
}

/** Replace {{vars}}. Unknown variables are left untouched. Resolves nested references up to depth 5. */
export function interpolate(input: string, vars: VarMap, opts: InterpolateOptions = {}, depth = 0): string {
  if (!input || !input.includes("{{")) return input;
  return input.replace(VAR_PATTERN, (whole, name: string) => {
    if (name in DYNAMIC) return opts.keepDynamic ? whole : DYNAMIC[name]();
    const entry = vars.get(name);
    if (!entry) return whole;
    if (entry.secret && opts.secretReplacer) return opts.secretReplacer(name);
    if (depth >= 5) return entry.value;
    return interpolate(entry.value, vars, opts, depth + 1);
  });
}

export function unresolvedVariables(input: string, vars: VarMap): string[] {
  return findVariables(input)
    .map((m) => m.name)
    .filter((n) => !vars.has(n) && !(n in DYNAMIC));
}

export function maskValue(value: string): string {
  if (!value) return "";
  return "•".repeat(Math.min(Math.max(value.length, 6), 16));
}
