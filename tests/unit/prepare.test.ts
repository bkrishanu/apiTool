import { describe, expect, it } from "vitest";
import { kv, newCollection, newFolder, newRequest, variable } from "@/lib/factories";
import { prepareRequest, resolveEffectiveAuth } from "@/lib/prepare";
import { buildVarMap } from "@/lib/variables";

const vars = buildVarMap([{ scope: "env", variables: [variable("HOST", "https://api.test"), variable("TOKEN", "tok"), variable("ID", "7")] }]);

describe("resolveEffectiveAuth", () => {
  it("walks request → nearest folder → collection", () => {
    const col = newCollection("C", { auth: { type: "bearer", bearer: { token: "col" } } });
    const outer = newFolder("outer");
    outer.auth = { type: "basic", basic: { username: "u", password: "p" } };
    const inner = newFolder("inner");
    const req = newRequest();
    expect(resolveEffectiveAuth(req, [outer, inner], col).auth.type).toBe("basic");
    expect(resolveEffectiveAuth(req, [], col).source).toContain("Collection");
    expect(resolveEffectiveAuth({ ...req, auth: { type: "none" } }, [outer], col).auth.type).toBe("none");
    expect(resolveEffectiveAuth(req, [], undefined).auth.type).toBe("none");
  });
});

describe("prepareRequest", () => {
  it("resolves URL, params, path variables and headers", () => {
    const req = newRequest({
      method: "GET",
      url: "{{HOST}}/items/:id?limit=5&q=a%26b",
      params: [kv("limit", "5"), kv("q", "a%26b"), kv("off", "1", false)],
      pathVariables: [kv("id", "{{ID}}")],
      headers: [kv("X-Trace", "{{ID}}"), kv("Disabled", "x", false)],
    });
    const p = prepareRequest(req, { vars, effectiveAuth: { type: "none" } });
    expect(p.url).toBe("https://api.test/items/7?limit=5&q=a%26b");
    expect(p.headers).toEqual([["X-Trace", "7"]]);
    expect(p.body).toBeNull();
  });

  it("merges collection headers with request overrides (case-insensitive)", () => {
    const req = newRequest({ url: "https://a.test", headers: [kv("x-sandbox-name", "dev")] });
    const p = prepareRequest(req, { vars, effectiveAuth: { type: "none" }, collectionHeaders: [kv("X-Sandbox-Name", "prod"), kv("x-api-key", "k")] });
    expect(p.headers).toEqual([
      ["X-Sandbox-Name", "dev"],
      ["x-api-key", "k"],
    ]);
  });

  it("applies bearer, basic and api-key auth", () => {
    const req = newRequest({ url: "https://a.test/x" });
    expect(prepareRequest(req, { vars, effectiveAuth: { type: "bearer", bearer: { token: "{{TOKEN}}" } } }).headers).toContainEqual([
      "Authorization",
      "Bearer tok",
    ]);
    expect(prepareRequest(req, { vars, effectiveAuth: { type: "basic", basic: { username: "user", password: "pässword" } } }).headers[0][1]).toBe(
      `Basic ${Buffer.from("user:pässword").toString("base64")}`,
    );
    expect(prepareRequest(req, { vars, effectiveAuth: { type: "apikey", apikey: { key: "api_key", value: "{{TOKEN}}", addTo: "query" } } }).url).toBe(
      "https://a.test/x?api_key=tok",
    );
  });

  it("uses the fetched token, or falls back to the token variable", () => {
    const req = newRequest({ url: "https://a.test" });
    const auth = {
      type: "adobe-ims" as const,
      adobeIms: { imsHost: "", clientId: "", clientSecret: "", scopes: "", tokenVariable: "TOKEN", autoFetch: false },
    };
    expect(prepareRequest(req, { vars, effectiveAuth: auth }).headers).toContainEqual(["Authorization", "Bearer tok"]);
    expect(prepareRequest(req, { vars, effectiveAuth: auth, accessToken: "fresh" }).headers).toContainEqual(["Authorization", "Bearer fresh"]);
  });

  it("sets content types for bodies and skips bodies on GET", () => {
    const post = newRequest({
      method: "POST",
      url: "https://a.test",
      body: { mode: "raw", raw: '{"id":"{{ID}}"}', rawLanguage: "json", formData: [], urlencoded: [] },
    });
    const p = prepareRequest(post, { vars, effectiveAuth: { type: "none" } });
    expect(p.body).toEqual({ type: "text", text: '{"id":"7"}' });
    expect(p.headers).toContainEqual(["Content-Type", "application/json"]);

    const form = newRequest({
      method: "POST",
      url: "https://a.test",
      body: { mode: "urlencoded", raw: "", rawLanguage: "json", formData: [], urlencoded: [kv("a b", "c&d")] },
    });
    expect(prepareRequest(form, { vars, effectiveAuth: { type: "none" } }).body).toEqual({ type: "text", text: "a%20b=c%26d" });

    const get = { ...post, method: "GET" as const };
    expect(prepareRequest(get, { vars, effectiveAuth: { type: "none" } }).body).toBeNull();
  });

  it("drops a user Content-Type without boundary for multipart bodies", () => {
    const req = newRequest({
      method: "POST",
      url: "https://a.test",
      headers: [kv("Content-Type", "multipart/form-data")],
      body: { mode: "form-data", raw: "", rawLanguage: "json", urlencoded: [], formData: [{ id: "1", key: "f", value: "v", enabled: true, kind: "text" }] },
    });
    const p = prepareRequest(req, { vars, effectiveAuth: { type: "none" } });
    expect(p.headers.find(([k]) => k.toLowerCase() === "content-type")).toBeUndefined();
    expect(p.body).toEqual({ type: "multipart", parts: [{ name: "f", value: "v" }] });
  });
});
