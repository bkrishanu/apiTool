import { describe, expect, it } from "vitest";
import { kv } from "@/lib/factories";
import { applyPathVariables, extractPathVariableNames, finalizeUrl, paramsFromUrl, urlWithParams } from "@/lib/url";

describe("url helpers", () => {
  it("derives params from the URL and keeps disabled rows", () => {
    const disabled = kv("debug", "1", false);
    const params = paramsFromUrl("https://x.test/a?limit=10&q={{TERM}}&flag", [kv("limit", "5"), disabled]);
    expect(params.map((p) => [p.key, p.value, p.enabled])).toEqual([
      ["limit", "10", true],
      ["q", "{{TERM}}", true],
      ["flag", "", true],
      ["debug", "1", false],
    ]);
  });

  it("escapes & and # typed into the params table so the URL round-trips", () => {
    const url = urlWithParams("https://x.test/a", [kv("q", "a&b#c"), kv("k=1", "v")]);
    expect(url).toBe("https://x.test/a?q=a%26b%23c&k%3D1=v");
    expect(paramsFromUrl(url, []).map((p) => [p.key, p.value])).toEqual([
      ["q", "a%26b%23c"],
      ["k%3D1", "v"],
    ]);
  });

  it("rebuilds the query from enabled params", () => {
    expect(urlWithParams("https://x.test/a?old=1#frag", [kv("a", "1"), kv("b", "2", false), kv("c", "")])).toBe("https://x.test/a?a=1&c#frag");
  });

  it("finds :path variables but not ports or variables in the host", () => {
    expect(extractPathVariableNames("http://localhost:8080/users/:id/posts/:postId?x=:nope")).toEqual(["id", "postId"]);
    expect(extractPathVariableNames("{{PLATFORM_GATEWAY}}/data/:CONTAINER_ID/schemas")).toEqual(["CONTAINER_ID"]);
  });

  it("substitutes and encodes path variables", () => {
    const url = applyPathVariables("https://x.test/users/:id/files/:name", [kv("id", "{{ID}}"), kv("name", "a b/c")], (s) => s.replace("{{ID}}", "42"));
    expect(url).toBe("https://x.test/users/42/files/a%20b%2Fc");
  });

  it("does not replace partial matches", () => {
    expect(applyPathVariables("https://x.test/:id/:idx", [kv("id", "1")], (s) => s)).toBe("https://x.test/1/:idx");
  });

  it("adds a scheme and encodes the query, keeping existing escapes", () => {
    expect(finalizeUrl("api.test/a b?q=hello world&x=%20")).toBe("https://api.test/a%20b?q=hello%20world&x=%20");
  });
});
