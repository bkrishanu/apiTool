import { beforeEach, describe, expect, it } from "vitest";
import { newRequest } from "@/lib/factories";
import { headerValueSuggestions } from "@/lib/header-names";
import { generatedJsonValue } from "@/lib/json-locate";
import { prepareRequest } from "@/lib/prepare";
import { buildVarMap, counterName, FIXED_GENERATOR_KINDS, interpolate, isDynamic, peekCounter, setCounterSource, unresolvedVariables } from "@/lib/variables";

const counts = new Map<string, number>();
beforeEach(() => {
  counts.clear();
  setCounterSource({
    next: (c) => {
      const n = (counts.get(c) ?? 0) + 1;
      counts.set(c, n);
      return n;
    },
    peek: (c) => (counts.get(c) ?? 0) + 1,
  });
});

const vars = buildVarMap([]);
const send = (body: string, url = "https://api.test/items") =>
  prepareRequest(newRequest({ method: "POST", url, body: { ...newRequest().body, mode: "raw", raw: body, rawLanguage: "json" } }), {
    vars,
    effectiveAuth: { type: "none" },
  });

describe("{{$counter}}", () => {
  it("is a dynamic variable, by default and by name", () => {
    expect(counterName("$counter")).toBe("default");
    expect(counterName("$counter:orders")).toBe("orders");
    expect(counterName("$counter:")).toBeUndefined();
    expect(isDynamic("$counter")).toBe(true);
    expect(isDynamic("$counter:orders")).toBe(true);
    expect(unresolvedVariables("Sample {{$counter}}", vars)).toEqual([]);
  });

  it("goes up by one per request: Sample 1, Sample 2, …", () => {
    expect(peekCounter("default")).toBe(1);
    expect((send('{"firstName":"Sample {{$counter}}"}').body as { text: string }).text).toBe('{"firstName":"Sample 1"}');
    expect((send('{"firstName":"Sample {{$counter}}"}').body as { text: string }).text).toBe('{"firstName":"Sample 2"}');
    expect(peekCounter("default")).toBe(3);
  });

  it("gives every use within one request the same number", () => {
    const p = send('{"name":"Sample {{$counter}}","email":"sample{{$counter}}@test.dev"}', "https://api.test/items/{{$counter}}");
    expect((p.body as { text: string }).text).toBe('{"name":"Sample 1","email":"sample1@test.dev"}');
    expect(p.url).toBe("https://api.test/items/1");
  });

  it("keeps named counters apart", () => {
    send('{"a":{{$counter}},"b":{{$counter:orders}}}');
    const p = send('{"a":{{$counter}},"b":{{$counter:orders}}}');
    expect((p.body as { text: string }).text).toBe('{"a":2,"b":2}');
    counts.delete("orders"); // reset
    expect((send('{"b":{{$counter:orders}}}').body as { text: string }).text).toBe('{"b":1}');
  });

  it("is not counted by previews (keepDynamic)", () => {
    expect(interpolate("{{$counter}}", vars, { keepDynamic: true })).toBe("{{$counter}}");
    expect(peekCounter("default")).toBe(1);
  });

  it("is only offered as a new value on every send, numeric in JSON unless the attribute is a string", () => {
    expect(FIXED_GENERATOR_KINDS).not.toContain("counter");
    expect(generatedJsonValue("counter", "dynamic", "number")).toBe("{{$counter}}");
    expect(generatedJsonValue("counter", "dynamic", "string")).toBe('"{{$counter}}"');
  });
});

describe("header value suggestions", () => {
  it("lists standard values for common headers, matched in any case", () => {
    expect(headerValueSuggestions("content-type")).toContain("application/json");
    expect(headerValueSuggestions(" Accept ")).toContain("*/*");
    expect(headerValueSuggestions("x-custom")).toBeUndefined();
  });
});
