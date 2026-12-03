import { describe, expect, it } from "vitest";
import { parseCsv, parseDataFile } from "@/lib/csv";
import { collectionFromOpenApi, parseOpenApiText } from "@/lib/openapi/import";
import type { FolderItem, RequestItem } from "@/lib/types";

describe("CSV / data files", () => {
  it("parses quoted fields, escaped quotes, CRLF and blank lines", () => {
    const rows = parseCsv('﻿id,name,note\r\n1,"Smith, Jane","said ""hi"""\r\n\r\n2,Bob,"multi\nline"\n');
    expect(rows).toEqual([
      { id: "1", name: "Smith, Jane", note: 'said "hi"' },
      { id: "2", name: "Bob", note: "multi\nline" },
    ]);
  });

  it("reads JSON arrays and stringifies non-string values", () => {
    expect(parseDataFile('[{"a":1,"b":"x","c":{"d":true}}]', "data.json")).toEqual([{ a: "1", b: "x", c: '{"d":true}' }]);
    expect(() => parseDataFile('{"a":1}', "data.json")).toThrow(/array/);
  });
});

describe("OpenAPI import", () => {
  const yamlSpec = `
openapi: 3.0.0
info:
  title: Pet Store
servers:
  - url: https://petstore.example.com/v1
components:
  securitySchemes:
    bearerAuth:
      type: http
      scheme: bearer
security:
  - bearerAuth: []
paths:
  /pets/{petId}:
    get:
      tags: [pets]
      summary: Get a pet
      parameters:
        - name: petId
          in: path
          required: true
          schema: { type: string }
`;

  it("detects OpenAPI in YAML and JSON, and rejects other documents", () => {
    expect(parseOpenApiText(yamlSpec)).toMatchObject({ openapi: "3.0.0" });
    expect(parseOpenApiText(JSON.stringify({ swagger: "2.0", paths: {} }))).not.toBeNull();
    expect(parseOpenApiText('{"info":{"name":"x"},"item":[]}')).toBeNull();
    expect(parseOpenApiText("not: [valid")).toBeNull();
  });

  it("creates an editable collection with a baseUrl variable and auth", () => {
    const col = collectionFromOpenApi(parseOpenApiText(yamlSpec)!);
    expect(col.name).toBe("Pet Store");
    expect(col.readOnly).toBe(false);
    expect(col.variables.map((v) => [v.key, v.value])).toEqual([
      ["baseUrl", "https://petstore.example.com"],
      ["token", ""],
    ]);
    expect(col.auth).toEqual({ type: "bearer", bearer: { token: "{{token}}" } });
    const req = (col.items[0] as FolderItem).items[0] as RequestItem;
    expect(req.url).toBe("{{baseUrl}}/v1/pets/:petId");
    expect(req.pathVariables.map((p) => p.key)).toEqual(["petId"]);
  });

  it("prefixes relative servers with {{baseUrl}}", () => {
    const col = collectionFromOpenApi({ openapi: "3.0.0", info: { title: "Rel" }, servers: [{ url: "/api" }], paths: { "/x": { get: { summary: "X" } } } });
    expect((col.items[0] as RequestItem).url).toBe("{{baseUrl}}/api/x");
  });
});
