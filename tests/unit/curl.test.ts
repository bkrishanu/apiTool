import { describe, expect, it } from "vitest";
import { parseCurl, shellQuote, toCurl, tokenizeShell } from "@/lib/curl";

describe("toCurl", () => {
  it("quotes values safely", () => {
    expect(shellQuote("simple")).toBe("simple");
    expect(shellQuote("it's")).toBe(`'it'\\''s'`);
    expect(shellQuote("")).toBe("''");
  });

  it("builds a multi-line command", () => {
    const out = toCurl({
      method: "POST",
      url: "https://api.test/items?a=1&b=2",
      headers: [
        ["Content-Type", "application/json"],
        ["Authorization", "Bearer x"],
      ],
      body: { type: "text", text: '{"name":"O\'Brien"}' },
    });
    expect(out).toBe(
      [
        "curl -X POST 'https://api.test/items?a=1&b=2'",
        "-H 'Content-Type: application/json'",
        "-H 'Authorization: Bearer x'",
        `--data-raw '{"name":"O'\\''Brien"}'`,
      ].join(" \\\n  "),
    );
  });

  it("omits -X for GET and renders multipart parts", () => {
    expect(toCurl({ method: "GET", url: "https://a.test", headers: [], body: null }, { multiline: false })).toBe("curl https://a.test");
    const mp = toCurl(
      {
        method: "POST",
        url: "https://a.test",
        headers: [],
        body: {
          type: "multipart",
          parts: [
            { name: "a", value: "1" },
            { name: "f", fileName: "x.csv", contentType: "text/csv", data: "" },
          ],
        },
      },
      { multiline: false },
    );
    expect(mp).toContain("-F a=1");
    expect(mp).toContain("-F 'f=@x.csv;type=text/csv'");
  });
});

describe("parseCurl", () => {
  it("tokenizes quotes, escapes and continuations", () => {
    expect(tokenizeShell(`curl 'a b' "c \\"d\\"" e\\ f \\\n -H x`)).toEqual(["curl", "a b", 'c "d"', "e f", "-H", "x"]);
  });

  it("parses a typical AEP request", () => {
    const req = parseCurl(`curl -X GET \\
      'https://platform.adobe.io/data/foundation/catalog/dataSets?limit=5' \\
      -H 'Authorization: Bearer abc' \\
      -H 'x-api-key: key' \\
      -H 'x-sandbox-name: prod'`);
    expect(req.method).toBe("GET");
    expect(req.url).toBe("https://platform.adobe.io/data/foundation/catalog/dataSets?limit=5");
    expect(req.params.map((p) => [p.key, p.value])).toEqual([["limit", "5"]]);
    expect(req.auth).toEqual({ type: "bearer", bearer: { token: "abc" } });
    expect(req.headers.map((h) => h.key)).toEqual(["x-api-key", "x-sandbox-name"]);
  });

  it("infers POST with a JSON body", () => {
    const req = parseCurl(`curl https://a.test/x -H "Content-Type: application/json" -d '{"a":1}'`);
    expect(req.method).toBe("POST");
    expect(req.body.mode).toBe("raw");
    expect(req.body.rawLanguage).toBe("json");
    expect(JSON.parse(req.body.raw)).toEqual({ a: 1 });
  });

  it("parses urlencoded data, basic auth and forms", () => {
    const form = parseCurl(`curl -u user:pa:ss https://ims.test/token -d 'grant_type=client_credentials&scope=a%20b'`);
    expect(form.auth).toEqual({ type: "basic", basic: { username: "user", password: "pa:ss" } });
    expect(form.body.mode).toBe("urlencoded");
    expect(form.body.urlencoded.map((p) => [p.key, p.value])).toEqual([
      ["grant_type", "client_credentials"],
      ["scope", "a b"],
    ]);

    const mp = parseCurl(`curl https://a.test -F 'file=@data.csv;type=text/csv' -F name=demo`);
    expect(mp.body.mode).toBe("form-data");
    expect(mp.body.formData.map((f) => [f.key, f.kind, f.fileName ?? f.value])).toEqual([
      ["file", "file", "data.csv"],
      ["name", "text", "demo"],
    ]);
  });

  it("supports cmd.exe continuations and -G", () => {
    const req = parseCurl(`curl -G https://a.test/search ^\n  --data-urlencode "q=x"`);
    expect(req.method).toBe("GET");
    expect(req.url).toBe("https://a.test/search?q=x");
  });

  it("rejects non-curl input", () => {
    expect(() => parseCurl("wget https://a.test")).toThrow(/curl/);
    expect(() => parseCurl("curl -H 'a: b'")).toThrow(/URL/);
  });
});
