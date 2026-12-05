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

const zoneCache = new Map<string, boolean>();

/** Whether `tz` is an IANA time zone this runtime knows, e.g. "Asia/Kolkata". */
export function isTimeZone(tz: string): boolean {
  let ok = zoneCache.get(tz);
  if (ok === undefined) {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: tz });
      ok = !!tz;
    } catch {
      ok = false;
    }
    zoneCache.set(tz, ok);
  }
  return ok;
}

export function isUtcZone(tz: string | undefined): boolean {
  return !tz || tz === "UTC" || tz === "Etc/UTC" || tz === "GMT";
}

/** ICU (and so browsers) still list some zones under their old names; show the current ones. */
const RENAMED_ZONES: Record<string, string> = {
  "Asia/Calcutta": "Asia/Kolkata",
  "Asia/Katmandu": "Asia/Kathmandu",
  "Asia/Saigon": "Asia/Ho_Chi_Minh",
  "Asia/Rangoon": "Asia/Yangon",
  "Europe/Kiev": "Europe/Kyiv",
  "America/Godthab": "America/Nuuk",
  "Atlantic/Faeroe": "Atlantic/Faroe",
  "Pacific/Enderbury": "Pacific/Kanton",
};

function currentZoneName(tz: string): string {
  const renamed = RENAMED_ZONES[tz];
  return renamed && isTimeZone(renamed) ? renamed : tz;
}

/** The browser's own time zone, e.g. "Europe/Berlin". */
export function localTimeZone(): string {
  return currentZoneName(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
}

/** Time zones offered by the Generate menus: UTC first, then every IANA zone the browser knows, A–Z. */
export function timeZones(): string[] {
  const all = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
  const zones = new Set(all.filter((z) => !isUtcZone(z)).map(currentZoneName));
  return ["UTC", ...[...zones].sort()];
}

const pad2 = (n: number) => String(n).padStart(2, "0");

/**
 * Current time in `timeZone` as ISO 8601 with its UTC offset and no milliseconds,
 * e.g. 2026-12-05T20:00:00+05:30. UTC is written with a "Z", like utcNow().
 */
export function zonedNow(timeZone: string, date = new Date()): string {
  if (isUtcZone(timeZone)) return utcNow(date);
  const parts: Record<string, string> = {};
  for (const p of new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(date))
    parts[p.type] = p.value;
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  const offset = Math.round((asUtc - Math.floor(date.getTime() / 1000) * 1000) / 60_000);
  const abs = Math.abs(offset);
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}${offset < 0 ? "-" : "+"}${pad2(Math.floor(abs / 60))}:${pad2(abs % 60)}`;
}

/* ------------------------------------------------------------------ */
/* Counters: {{$counter}} / {{$counter:name}} count up by one per send */
/* ------------------------------------------------------------------ */

/** The counter variable: {{$counter}} is the default counter, {{$counter:orders}} a named one. */
export const COUNTER_VARIABLE = "$counter";
const COUNTER_PREFIX = "$counter:";
export const DEFAULT_COUNTER = "default";
const COUNTER_NAME = /^[\w.-]{1,64}$/;

/** The counter a variable name refers to ("default" for $counter), or undefined when it is not a counter. */
export function counterName(name: string): string | undefined {
  if (name === COUNTER_VARIABLE) return DEFAULT_COUNTER;
  if (!name.startsWith(COUNTER_PREFIX)) return undefined;
  const n = name.slice(COUNTER_PREFIX.length);
  return COUNTER_NAME.test(n) ? n : undefined;
}

/** The {{variable}} name for a counter. */
export function counterVariable(counter: string): string {
  return counter === DEFAULT_COUNTER ? COUNTER_VARIABLE : `${COUNTER_PREFIX}${counter}`;
}

export interface CounterSource {
  /** Count up and return the new value (1 on the first send). */
  next: (counter: string) => number;
  /** The value the next send will use, without counting. */
  peek: (counter: string) => number;
}

const memoryCounters = new Map<string, number>();
let counterSource: CounterSource = {
  next: (c) => {
    const n = (memoryCounters.get(c) ?? 0) + 1;
    memoryCounters.set(c, n);
    return n;
  },
  peek: (c) => (memoryCounters.get(c) ?? 0) + 1,
};

/** The workspace store registers itself here so counters persist (and reset) with the workspace. */
export function setCounterSource(source: CounterSource) {
  counterSource = source;
}

export function peekCounter(counter: string): number {
  return counterSource.peek(counter);
}

/** Values the "Generate" menus can produce, either fixed now or as a {{$variable}} regenerated on every send. */
export const GENERATORS = {
  utc: { label: "UTC time", example: "2026-12-05T14:30:00Z", variable: "$utcTimestamp", make: () => utcNow() },
  epoch: { label: "Epoch (seconds)", example: "1796481000", variable: "$timestamp", make: () => String(Math.floor(Date.now() / 1000)) },
  epochMs: { label: "Epoch (milliseconds)", example: "1796481000000", variable: "$epochMs", make: () => String(Date.now()) },
  uuid: { label: "UUID", example: "3f2b…-…", variable: "$randomUUID", make: () => crypto.randomUUID() },
  counter: {
    label: "Counter (1, 2, 3…)",
    example: "1, 2, 3…",
    variable: COUNTER_VARIABLE,
    make: () => String(peekCounter(DEFAULT_COUNTER)),
    dynamicOnly: true,
  },
} as const;
export type GeneratorKind = keyof typeof GENERATORS;
export const GENERATOR_KINDS = Object.keys(GENERATORS) as GeneratorKind[];

export interface Generator {
  label: string;
  example: string;
  variable: string;
  make: () => string;
  /** Only makes sense as a {{$variable}} (a counter counts sends), so "Fixed value" menus leave it out. */
  dynamicOnly?: boolean;
}

/** The generators a "Fixed value" menu offers. */
export const FIXED_GENERATOR_KINDS = GENERATOR_KINDS.filter((k) => !(GENERATORS[k] as Generator).dynamicOnly);

/** Prefix of the dynamic variable for the current time in a time zone: {{$datetime:Asia/Kolkata}}. */
export const ZONED_DATETIME_PREFIX = "$datetime:";

/** A generator; the date-time one ("utc") follows `timeZone` when that is not UTC. */
export function generator(kind: GeneratorKind, timeZone?: string): Generator {
  if (kind !== "utc" || isUtcZone(timeZone) || !isTimeZone(timeZone!)) return GENERATORS[kind];
  const tz = timeZone!;
  return { label: `Time (${tz})`, example: zonedNow(tz), variable: `${ZONED_DATETIME_PREFIX}${tz}`, make: () => zonedNow(tz) };
}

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

export const DYNAMIC_VARIABLES = [...Object.keys(DYNAMIC), COUNTER_VARIABLE];

function zonedVariableZone(name: string): string | undefined {
  if (!name.startsWith(ZONED_DATETIME_PREFIX)) return undefined;
  const tz = name.slice(ZONED_DATETIME_PREFIX.length);
  return isTimeZone(tz) ? tz : undefined;
}

export function isDynamic(name: string): boolean {
  return name in DYNAMIC || zonedVariableZone(name) !== undefined || counterName(name) !== undefined;
}

/**
 * A fresh value for a dynamic variable ($guid, $datetime:Europe/Paris, $counter, …); undefined if it is not one.
 * A counter counts up once per `counters` map, so every {{$counter}} in one request gets the same number.
 */
export function dynamicValue(name: string, counters?: Map<string, string>): string | undefined {
  if (name in DYNAMIC) return DYNAMIC[name]();
  const counter = counterName(name);
  if (counter !== undefined) {
    const seen = counters?.get(counter);
    if (seen !== undefined) return seen;
    const value = String(counterSource.next(counter));
    counters?.set(counter, value);
    return value;
  }
  const tz = zonedVariableZone(name);
  return tz === undefined ? undefined : zonedNow(tz);
}

export interface InterpolateOptions {
  /** Replace secret values with this function's output (used for masking). */
  secretReplacer?: (name: string) => string;
  /** Do not resolve dynamic ($guid…) variables. */
  keepDynamic?: boolean;
  /** Counter values already used by this request (filled in as counters are read). */
  counters?: Map<string, string>;
}

/** Replace {{vars}}. Unknown variables are left untouched. Resolves nested references up to depth 5. */
export function interpolate(input: string, vars: VarMap, opts: InterpolateOptions = {}, depth = 0): string {
  if (!input || !input.includes("{{")) return input;
  return input.replace(VAR_PATTERN, (whole, name: string) => {
    if (isDynamic(name)) return opts.keepDynamic ? whole : dynamicValue(name, opts.counters)!;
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
    .filter((n) => !vars.has(n) && !isDynamic(n));
}

export function maskValue(value: string): string {
  if (!value) return "";
  return "•".repeat(Math.min(Math.max(value.length, 6), 16));
}
