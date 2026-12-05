import { generator, type GeneratorKind } from "./variables";

/**
 * Find every leaf value in a JSON document together with its path and position in the text, so a
 * single attribute can be replaced in place (keeping the user's formatting). Bare `{{variables}}`
 * are accepted as values, as they are in request bodies.
 */
export type JsonLeafType = "string" | "number" | "boolean" | "null" | "placeholder";

export interface JsonLeaf {
  /** e.g. `events[0].xdmMeta.timestamp` */
  path: string;
  /** The attribute's own name (or `[n]` for array items). */
  name: string;
  type: JsonLeafType;
  /** Raw text of the value, e.g. `"abc"` or `42`. */
  raw: string;
  /** Value span in the text: [start, end). */
  start: number;
  end: number;
  /** Where the member starts (its key), so a caret on the key also selects it. */
  memberStart: number;
}

const IDENT = /^[A-Za-z_$][\w$]*$/;

function joinPath(parent: string, key: string | number): string {
  if (typeof key === "number") return `${parent}[${key}]`;
  if (IDENT.test(key)) return parent ? `${parent}.${key}` : key;
  return `${parent}[${JSON.stringify(key)}]`;
}

/** Returns undefined when the text is not (placeholder-tolerant) JSON. */
export function locateJsonLeaves(text: string): JsonLeaf[] | undefined {
  const leaves: JsonLeaf[] = [];
  let i = 0;

  const ws = () => {
    while (i < text.length && /\s/.test(text[i])) i++;
  };
  const fail = (): never => {
    throw new Error("invalid");
  };

  const readString = (): string => {
    const start = i;
    i++; // opening quote
    while (i < text.length && text[i] !== '"') i += text[i] === "\\" ? 2 : 1;
    if (i >= text.length) fail();
    i++;
    return JSON.parse(text.slice(start, i)) as string;
  };

  const value = (path: string, name: string, memberStart: number) => {
    ws();
    const ch = text[i];
    if (ch === "{" && text[i + 1] !== "{") return object(path);
    if (ch === "[") return array(path);
    const start = i;
    let type: JsonLeafType;
    if (ch === '"') {
      readString();
      type = "string";
    } else if (ch === "{" && text[i + 1] === "{") {
      const close = text.indexOf("}}", i + 2);
      if (close < 0) fail();
      i = close + 2;
      type = "placeholder";
    } else {
      const m = /^(-?\d+(\.\d+)?([eE][+-]?\d+)?|true|false|null)/.exec(text.slice(i));
      if (!m) fail();
      i += m![0].length;
      type = m![0] === "null" ? "null" : m![0] === "true" || m![0] === "false" ? "boolean" : "number";
    }
    leaves.push({ path, name, type, raw: text.slice(start, i), start, end: i, memberStart });
  };

  const object = (path: string) => {
    i++; // {
    ws();
    if (text[i] === "}") {
      i++;
      return;
    }
    for (;;) {
      ws();
      if (text[i] !== '"') fail();
      const memberStart = i;
      const key = readString();
      ws();
      if (text[i] !== ":") fail();
      i++;
      value(joinPath(path, key), key, memberStart);
      ws();
      if (text[i] === ",") {
        i++;
        continue;
      }
      if (text[i] === "}") {
        i++;
        return;
      }
      fail();
    }
  };

  const array = (path: string) => {
    i++; // [
    ws();
    if (text[i] === "]") {
      i++;
      return;
    }
    for (let n = 0; ; n++) {
      ws();
      value(joinPath(path, n), `[${n}]`, i);
      ws();
      if (text[i] === ",") {
        i++;
        continue;
      }
      if (text[i] === "]") {
        i++;
        return;
      }
      fail();
    }
  };

  try {
    ws();
    if (text[i] !== "{" && text[i] !== "[") return undefined;
    value("", "", i);
    ws();
    if (i !== text.length) return undefined;
    return leaves;
  } catch {
    return undefined;
  }
}

/** The leaf whose member (key through value) contains the caret. */
export function leafAt(leaves: JsonLeaf[], caret: number): JsonLeaf | undefined {
  return leaves.find((l) => caret >= l.memberStart && caret <= l.end);
}

export function replaceLeaf(text: string, leaf: Pick<JsonLeaf, "start" | "end">, raw: string): string {
  return text.slice(0, leaf.start) + raw + text.slice(leaf.end);
}

/**
 * JSON text for a generated value replacing `leaf`. Date-times (UTC or `timeZone`) and UUIDs are strings. Epoch times and counters are
 * numbers unless the attribute currently holds a string. "dynamic" writes a {{$variable}} that makes
 * a new value on every send (bare for numbers, which Ferry substitutes before sending).
 */
export function generatedJsonValue(kind: GeneratorKind, mode: "fixed" | "dynamic", current: JsonLeafType, timeZone?: string): string {
  const g = generator(kind, timeZone);
  const numeric = (kind === "epoch" || kind === "epochMs" || kind === "counter") && current !== "string";
  if (mode === "fixed") return numeric ? g.make() : JSON.stringify(g.make());
  const placeholder = `{{${g.variable}}}`;
  return numeric ? placeholder : `"${placeholder}"`;
}
