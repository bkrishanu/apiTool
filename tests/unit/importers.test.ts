import { describe, expect, it } from "vitest";
import { variable } from "@/lib/factories";
import { detectImportKind, exportEnvironment, ImportError, mergeVariables, parseCollectionJson, parseEnvironmentJson } from "@/lib/importers";
import type { FolderItem, RequestItem } from "@/lib/types";

describe("environment import", () => {
  it("accepts a flat object and flags likely secrets", () => {
    const env = parseEnvironmentJson(JSON.stringify({ CLIENT_ID: "abc", CLIENT_SECRET: "s", RETRIES: 3, ENABLED: true }));
    expect(env.format).toBe("object");
    expect(env.variables.map((v) => [v.key, v.value, !!v.secret])).toEqual([
      ["CLIENT_ID", "abc", false],
      ["CLIENT_SECRET", "s", true],
      ["RETRIES", "3", false],
      ["ENABLED", "true", false],
    ]);
  });

  it("accepts an array of key/value pairs", () => {
    const env = parseEnvironmentJson(
      JSON.stringify([
        { key: "A", value: "1" },
        { key: "B", value: "2", enabled: false, secret: true },
      ]),
    );
    expect(env.format).toBe("array");
    expect(env.variables[1]).toMatchObject({ key: "B", enabled: false, secret: true });
  });

  it("accepts a Postman environment", () => {
    const env = parseEnvironmentJson(
      JSON.stringify({
        name: "AEP Dev",
        values: [
          { key: "API_KEY", value: "k", enabled: true, type: "default" },
          { key: "SECRET", value: "s", enabled: true, type: "secret" },
        ],
        _postman_variable_scope: "environment",
      }),
    );
    expect(env.format).toBe("postman");
    expect(env.name).toBe("AEP Dev");
    expect(env.variables[1].secret).toBe(true);
  });

  it("round-trips the Ferry format and can strip secrets", () => {
    const vars = [variable("A", "1"), variable("S", "hidden", true)];
    const exported = exportEnvironment({ id: "e", name: "Prod", variables: vars }, { stripSecrets: true });
    expect(exported.environment.variables[1]).toEqual({ key: "S", value: "", enabled: true, secret: true });
    const parsed = parseEnvironmentJson(JSON.stringify(exported));
    expect(parsed.format).toBe("ferry");
    expect(parsed.name).toBe("Prod");
  });

  it("reports invalid input clearly", () => {
    expect(() => parseEnvironmentJson("{nope")).toThrow(ImportError);
    expect(() => parseEnvironmentJson("{}")).toThrow(/no variables/);
    expect(() => parseEnvironmentJson('"text"')).toThrow(/Unrecognised/);
  });

  it("merges by key", () => {
    const merged = mergeVariables([variable("A", "1"), variable("B", "2")], [variable("B", "3"), variable("C", "4")]);
    expect(merged.map((v) => `${v.key}=${v.value}`)).toEqual(["A=1", "B=3", "C=4"]);
  });
});

describe("collection import", () => {
  const postman = {
    info: { name: "Demo", schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json" },
    auth: { type: "bearer", bearer: [{ key: "token", value: "{{TOKEN}}", type: "string" }] },
    variable: [{ key: "base", value: "https://api.test" }],
    item: [
      {
        name: "Users",
        item: [
          {
            name: "Get user",
            request: {
              method: "GET",
              header: [{ key: "Accept", value: "application/json" }],
              url: {
                raw: "{{base}}/users/:id?expand=1",
                host: ["{{base}}"],
                path: ["users", ":id"],
                query: [
                  { key: "expand", value: "1" },
                  { key: "debug", value: "true", disabled: true },
                ],
                variable: [{ key: "id", value: "42" }],
              },
            },
          },
          {
            name: "Create user",
            request: {
              method: "POST",
              auth: { type: "noauth" },
              url: "{{base}}/users",
              body: { mode: "raw", raw: '{"name":"x"}', options: { raw: { language: "json" } } },
            },
          },
        ],
      },
      { name: "Login", request: { method: "POST", url: "{{base}}/login", body: { mode: "urlencoded", urlencoded: [{ key: "u", value: "me" }] } } },
    ],
  };

  it("detects kinds", () => {
    expect(detectImportKind(JSON.stringify(postman))).toBe("collection");
    expect(detectImportKind('{"A":"1"}')).toBe("environment");
    expect(detectImportKind('{"ferry":"workspace"}')).toBe("workspace");
    expect(detectImportKind("nope")).toBe("unknown");
  });

  it("converts a Postman v2.1 collection", () => {
    const { collection, format } = parseCollectionJson(JSON.stringify(postman));
    expect(format).toBe("postman");
    expect(collection.name).toBe("Demo");
    expect(collection.auth).toEqual({ type: "bearer", bearer: { token: "{{TOKEN}}" } });
    expect(collection.variables[0]).toMatchObject({ key: "base", value: "https://api.test" });

    const folder = collection.items[0] as FolderItem;
    expect(folder.kind).toBe("folder");
    const get = folder.items[0] as RequestItem;
    expect(get.url).toBe("{{base}}/users/:id?expand=1");
    expect(get.params.map((p) => [p.key, p.enabled])).toEqual([
      ["expand", true],
      ["debug", false],
    ]);
    expect(get.pathVariables).toMatchObject([{ key: "id", value: "42" }]);
    expect(get.auth.type).toBe("inherit");

    const create = folder.items[1] as RequestItem;
    expect(create.auth.type).toBe("none");
    expect(create.body).toMatchObject({ mode: "raw", rawLanguage: "json" });

    const login = collection.items[1] as RequestItem;
    expect(login.body.mode).toBe("urlencoded");
  });

  it("rejects unknown formats", () => {
    expect(() => parseCollectionJson('{"foo":1}')).toThrow(ImportError);
  });
});

describe("Adobe Developer Console Postman environment", () => {
  // same shape as the file the Developer Console downloads (values are fake)
  const exported = {
    name: "Super Admin",
    values: [
      { type: "text", value: "p8e-FAKE", key: "CLIENT_SECRET", enabled: true },
      { type: "text", value: "abc123clientid", key: "API_KEY", enabled: true },
      { type: "text", value: "", key: "ACCESS_TOKEN", enabled: true },
      { type: "text", value: ["AdobeID", "openid", "read_organizations"], key: "SCOPES", enabled: true },
      { type: "text", value: "TECH@techacct.adobe.com", key: "TECHNICAL_ACCOUNT_ID", enabled: true },
      { type: "text", value: "ims-na1.adobelogin.com", key: "IMS", enabled: true },
      { type: "text", value: "ORG123@AdobeOrg", key: "IMS_ORG", enabled: true },
    ],
  };

  it("is read as a Postman environment, with list values joined", () => {
    const env = parseEnvironmentJson(JSON.stringify(exported));
    expect(env.format).toBe("postman");
    expect(env.name).toBe("Super Admin");
    const get = (k: string) => env.variables.find((v) => v.key === k);
    expect(get("SCOPES")?.value).toBe("AdobeID,openid,read_organizations");
    expect(get("CLIENT_SECRET")?.secret).toBe(true);
    expect(get("ACCESS_TOKEN")?.secret).toBe(true);
  });

  it("maps API_KEY / IMS to Ferry's AEP names and adds missing template variables", () => {
    const env = parseEnvironmentJson(JSON.stringify(exported));
    const get = (k: string) => env.variables.find((v) => v.key === k)?.value;
    expect(get("CLIENT_ID")).toBe("abc123clientid");
    expect(get("IMS_HOST")).toBe("https://ims-na1.adobelogin.com");
    expect(get("PLATFORM_GATEWAY")).toBe("https://platform.adobe.io");
    expect(get("SANDBOX_NAME")).toBe("prod");
    expect(get("SCOPES")).toBe("AdobeID,openid,read_organizations"); // the export's scopes win over the template
    expect(env.adobe?.mapped).toEqual(["API_KEY → CLIENT_ID", "IMS → IMS_HOST"]);
    expect(env.variables.find((v) => v.key === "API_KEY")?.secret).toBeFalsy();
  });

  it("leaves non-Adobe environments untouched", () => {
    const env = parseEnvironmentJson(JSON.stringify({ BASE_URL: "https://x", TOKEN: "t" }));
    expect(env.adobe).toBeUndefined();
    expect(env.variables).toHaveLength(2);
  });
});
