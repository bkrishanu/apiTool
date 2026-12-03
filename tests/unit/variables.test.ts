import { describe, expect, it } from "vitest";
import { variable } from "@/lib/factories";
import { buildVarMap, findVariables, interpolate, unresolvedVariables } from "@/lib/variables";

describe("variables", () => {
  const vars = buildVarMap([
    { scope: "Global", variables: [variable("HOST", "global.example.com"), variable("ONLY_GLOBAL", "g")] },
    { scope: "Collection", variables: [variable("HOST", "collection.example.com"), variable("PATH", "/v1")] },
    { scope: "Environment", variables: [variable("HOST", "env.example.com"), variable("TOKEN", "s3cr3t", true), variable("DISABLED", "x", false, false)] },
  ]);

  it("applies precedence environment > collection > global", () => {
    expect(interpolate("https://{{HOST}}{{PATH}}", vars)).toBe("https://env.example.com/v1");
    expect(interpolate("{{ONLY_GLOBAL}}", vars)).toBe("g");
  });

  it("leaves unknown and disabled variables untouched and reports them", () => {
    expect(interpolate("{{NOPE}}/{{DISABLED}}", vars)).toBe("{{NOPE}}/{{DISABLED}}");
    expect(unresolvedVariables("{{NOPE}} {{HOST}} {{$guid}}", vars)).toEqual(["NOPE"]);
  });

  it("resolves nested references", () => {
    const nested = buildVarMap([{ scope: "e", variables: [variable("BASE", "https://{{HOST}}"), variable("HOST", "api.test")] }]);
    expect(interpolate("{{BASE}}/x", nested)).toBe("https://api.test/x");
  });

  it("stops on self-references", () => {
    const loop = buildVarMap([{ scope: "e", variables: [variable("A", "{{A}}")] }]);
    expect(interpolate("{{A}}", loop)).toBe("{{A}}");
  });

  it("tolerates whitespace inside braces", () => {
    expect(interpolate("{{ HOST }}", vars)).toBe("env.example.com");
  });

  it("generates dynamic values", () => {
    expect(interpolate("{{$guid}}", vars)).toMatch(/^[0-9a-f-]{36}$/);
    expect(Number(interpolate("{{$timestamp}}", vars))).toBeGreaterThan(1_600_000_000);
    expect(interpolate("{{$guid}}", vars, { keepDynamic: true })).toBe("{{$guid}}");
  });

  it("can mask secrets", () => {
    expect(interpolate("Bearer {{TOKEN}}", vars, { secretReplacer: (n) => `{{${n}}}` })).toBe("Bearer {{TOKEN}}");
  });

  it("finds variable positions", () => {
    expect(findVariables("a{{B}}c")).toEqual([{ name: "B", start: 1, end: 6 }]);
  });
});
