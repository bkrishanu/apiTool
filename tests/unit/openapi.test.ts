import { describe, expect, it } from "vitest";
import { mapAdobeOrigin } from "@/lib/aep";
import { baseUrlOf, convertOpenApi, mediaTypeHint, stableId } from "@/lib/openapi/convert";
import type { FolderItem, RequestItem } from "@/lib/types";

const oas3 = {
  openapi: "3.0.1",
  info: { title: "Catalog Service API", description: "Catalog is the system of record.\n\nMore text." },
  servers: [{ url: "//{environment}.adobe.io/data/foundation/catalog", variables: { environment: { default: "platform" } } }],
  tags: [{ name: "Datasets" }, { name: "Batches" }],
  components: {
    parameters: {
      sandbox: { name: "x-sandbox-name", in: "header", required: true, schema: { type: "string" } },
      limit: { name: "limit", in: "query", schema: { type: "integer" }, example: 20 },
    },
    schemas: {
      DataSet: {
        type: "object",
        required: ["name"],
        properties: {
          name: { type: "string", example: "My dataset" },
          id: { type: "string", readOnly: true },
          tags: { type: "array", items: { type: "string" } },
        },
      },
    },
  },
  paths: {
    "/batches": {
      get: {
        tags: ["Batches"],
        summary: "List batches",
        operationId: "listBatches",
        parameters: [{ $ref: "#/components/parameters/sandbox" }, { $ref: "#/components/parameters/limit" }],
      },
    },
    "/dataSets/{DATASET_ID}": {
      parameters: [{ name: "DATASET_ID", in: "path", required: true, schema: { type: "string" } }],
      patch: {
        tags: ["Datasets"],
        summary: "Update a dataset",
        parameters: [{ name: "Accept", in: "header", required: true, description: "Use `application/vnd.adobe.xed-id+json` for listings." }],
        requestBody: { content: { "application/json": { schema: { $ref: "#/components/schemas/DataSet" } } } },
      },
    },
    "/batches/{id}?action=COMPLETE": { post: { tags: ["Batches"], summary: "Complete", parameters: [{ name: "id", in: "path", required: true }] } },
  },
};

describe("convertOpenApi", () => {
  const col = convertOpenApi(oas3, { idPrefix: "aep-catalog", mapOrigin: mapAdobeOrigin, collectionHeaderNames: ["x-sandbox-name"] });

  it("maps servers to gateway variables", () => {
    expect(baseUrlOf(oas3, mapAdobeOrigin)).toBe("{{PLATFORM_GATEWAY}}/data/foundation/catalog");
    expect(baseUrlOf({ swagger: "2.0", host: "reactor.adobe.io", basePath: "/" }, mapAdobeOrigin)).toBe("{{REACTOR_GATEWAY}}");
  });

  it("groups operations by tag in tag order", () => {
    expect(col.items.map((i) => i.name)).toEqual(["Datasets", "Batches"]);
    expect(col.description).toBe("Catalog is the system of record.");
    expect(col.readOnly).toBe(true);
  });

  it("builds requests with params, path variables and headers", () => {
    const batches = (col.items[1] as FolderItem).items as RequestItem[];
    const list = batches[0];
    expect(list.method).toBe("GET");
    expect(list.url).toBe("{{PLATFORM_GATEWAY}}/data/foundation/catalog/batches");
    expect(list.params).toMatchObject([{ key: "limit", value: "20", enabled: false }]);
    expect(list.headers).toEqual([]); // x-sandbox-name is handled at collection level

    const complete = batches[1];
    expect(complete.url).toBe("{{PLATFORM_GATEWAY}}/data/foundation/catalog/batches/:id?action=COMPLETE");
    expect(complete.params).toMatchObject([{ key: "action", value: "COMPLETE", enabled: true }]);
  });

  it("generates example bodies from schemas and fills header hints", () => {
    const patch = (col.items[0] as FolderItem).items[0] as RequestItem;
    expect(patch.pathVariables).toMatchObject([{ key: "DATASET_ID" }]);
    expect(patch.headers).toMatchObject([{ key: "Accept", value: "application/vnd.adobe.xed-id+json", enabled: true }]);
    expect(JSON.parse(patch.body.raw)).toEqual({ name: "My dataset", tags: ["string"] });
    expect(patch.description).toMatch(/generated from the API schema/);
  });

  it("produces stable ids", () => {
    const again = convertOpenApi(oas3, { idPrefix: "aep-catalog", mapOrigin: mapAdobeOrigin });
    expect(again.items[0].id).toBe(col.items[0].id);
    expect(stableId("a")).not.toBe(stableId("b"));
  });

  it("handles Swagger 2.0 body parameters", () => {
    const sw = convertOpenApi(
      {
        swagger: "2.0",
        info: { title: "Schema Registry" },
        host: "platform.adobe.io",
        basePath: "/data/foundation/schemaregistry",
        paths: {
          "/tenant/schemas": {
            post: {
              summary: "Create",
              consumes: ["application/json"],
              parameters: [{ name: "body", in: "body", schema: { type: "object", properties: { title: { type: "string", example: "S" } } } }],
            },
          },
        },
      },
      { idPrefix: "sr", mapOrigin: mapAdobeOrigin },
    );
    const req = sw.items[0] as RequestItem;
    expect(req.url).toBe("{{PLATFORM_GATEWAY}}/data/foundation/schemaregistry/tenant/schemas");
    expect(JSON.parse(req.body.raw)).toEqual({ title: "S" });
  });
});

describe("mediaTypeHint", () => {
  it("extracts media types from header descriptions", () => {
    expect(mediaTypeHint("must be `application/vnd.api+json;revision=#` (where # …)")).toBe("application/vnd.api+json;revision=1");
    expect(mediaTypeHint("<code>application/vnd.adobe.xed+json; version=1</code>")).toBe("application/vnd.adobe.xed+json; version=1");
    expect(mediaTypeHint("no media type here")).toBeUndefined();
  });
});
