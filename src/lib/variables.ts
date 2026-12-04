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

/** Where a variable is defined; drives its colour in the editor. */
export type VarKind = "environment" | "collection" | "global" | "data";

export interface VarEntry {
  value: string;
  secret: boolean;
  /** Human-readable scope, e.g. "Environment · AEP". */
  scope: string;
  kind: VarKind;
}

export type VarMap = Map<string, VarEntry>;

export interface VarLayer {
  scope: string;
  /** Defaults to the kind named at the start of `scope` ("Environment …", "Collection", "Global", "Data"). */
  kind?: VarKind;
  variables: Variable[] | undefined;
}

function kindOf(layer: VarLayer): VarKind {
  if (layer.kind) return layer.kind;
  const s = layer.scope.toLowerCase();
  if (s.startsWith("collection")) return "collection";
  if (s.startsWith("global")) return "global";
  if (s.startsWith("data")) return "data";
  return "environment";
}

/**
 * Build a variable map. Layers are listed from LOWEST to HIGHEST precedence,
 * e.g. [globals, collection, environment] — later layers win.
 */
export function buildVarMap(layers: VarLayer[]): VarMap {
  const map: VarMap = new Map();
  for (const layer of layers) {
    const kind = kindOf(layer);
    for (const v of layer.variables ?? []) {
      if (!v.enabled || !v.key) continue;
      map.set(v.key, { value: v.value, secret: !!v.secret, scope: layer.scope, kind });
    }
  }
  return map;
}

/** Current UTC time as YYYY-MM-DDTHH:MM:SSZ (no milliseconds). */
export function utcNow(date = new Date()): string {
  return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}

/** Values the "Generate" menus can produce, either fixed now or as a {{$variable}} regenerated on every send. */
export const GENERATORS = {
  utc: { label: "UTC time", example: "2026-12-05T14:30:00Z", variable: "$utcTimestamp", make: () => utcNow() },
  epoch: { label: "Epoch (seconds)", example: "1796481000", variable: "$timestamp", make: () => String(Math.floor(Date.now() / 1000)) },
  epochMs: { label: "Epoch (milliseconds)", example: "1796481000000", variable: "$epochMs", make: () => String(Date.now()) },
  uuid: { label: "UUID", example: "3f2b…-…", variable: "$randomUUID", make: () => crypto.randomUUID() },
} as const;
export type GeneratorKind = keyof typeof GENERATORS;
export const GENERATOR_KINDS = Object.keys(GENERATORS) as GeneratorKind[];

const DYNAMIC: Record<string, () => string> = {
  $guid: () => crypto.randomUUID(),
  $randomUUID: () => crypto.randomUUID(),
  $timestamp: () => String(Math.floor(Date.now() / 1000)),
  $epoch: () => String(Math.floor(Date.now() / 1000)),
  $epochMs: () => String(Date.now()),
  $isoTimestamp: () => new Date().toISOString(),
  $utcTimestamp: () => utcNow(),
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

/** Highlight state of a {{variable}}: dynamic, unresolved, or the kind of scope that defines it. */
export function varState(name: string, vars: VarMap | undefined): "dynamic" | "unresolved" | VarKind {
  if (isDynamic(name)) return "dynamic";
  const entry = vars?.get(name);
  return entry ? entry.kind : "unresolved";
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
