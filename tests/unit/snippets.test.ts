import { describe, expect, it } from "vitest";
import type { PreparedRequest } from "@/lib/prepare";
import { generateSnippet, SNIPPET_LANGUAGES } from "@/lib/snippets";

const post: PreparedRequest = {
  method: "POST",
  url: "https://api.test/items?a=1",
  headers: [
    ["Content-Type", "application/json"],
    ["x-api-key", "k'ey"],
  ],
  body: { type: "text", text: '{"name":"O\'Brien","n":1}' },
};

const get: PreparedRequest = { method: "GET", url: "https://api.test/x", headers: [], body: null };

const multipart: PreparedRequest = {
  method: "POST",
  url: "https://api.test/upload",
  headers: [["Content-Type", "multipart/form-data; boundary=x"]],
  body: {
    type: "multipart",
    parts: [
      { name: "a", value: "1" },
      { name: "f", fileName: "data.csv", contentType: "text/csv", data: "" },
    ],
  },
};

describe("code snippets", () => {
  it("generates every language without throwing", () => {
    for (const { id } of SNIPPET_LANGUAGES) {
      for (const req of [post, get, multipart]) expect(generateSnippet(id, req).length).toBeGreaterThan(10);
    }
  });

  it("fetch uses JSON.stringify for JSON bodies", () => {
    const s = generateSnippet("fetch", post);
    expect(s).toContain('await fetch("https://api.test/items?a=1"');
    expect(s).toContain('"x-api-key": "k\'ey"');
    expect(s).toContain("body: JSON.stringify({");
    expect(s).toContain('"name": "O\'Brien"');
  });

  it("python passes the payload and headers", () => {
    const s = generateSnippet("python", post);
    expect(s).toContain('requests.request("POST", url, headers=headers, data=payload.encode("utf-8"))');
    expect(s).toContain('"x-api-key": "k\'ey"');
  });

  it("multipart drops the explicit Content-Type and lists parts", () => {
    const s = generateSnippet("python", multipart);
    expect(s).not.toContain("boundary=x");
    expect(s).toContain('files = {"f": ("data.csv", open("data.csv", "rb"), "text/csv")}');
    expect(generateSnippet("fetch", multipart)).toContain("new FormData()");
  });

  it("powershell escapes single quotes and sets the content type", () => {
    const s = generateSnippet("powershell", post);
    expect(s).toContain("'x-api-key' = 'k''ey'");
    expect(s).toContain("-ContentType 'application/json'");
  });

  it("go and java build requests", () => {
    expect(generateSnippet("go", post)).toContain('http.NewRequest("POST", "https://api.test/items?a=1", body)');
    expect(generateSnippet("go", get)).toContain('http.NewRequest("GET", "https://api.test/x", nil)');
    expect(generateSnippet("java", get)).toContain('.method("GET", HttpRequest.BodyPublishers.noBody())');
  });
});
