import { describe, expect, it } from "vitest";
import { kv, newRequest, variable } from "@/lib/factories";
import { generatedJsonValue, leafAt, locateJsonLeaves, replaceLeaf } from "@/lib/json-locate";
import { prepareRequest } from "@/lib/prepare";
import { expiresInToMs, tokenFromResponse } from "@/lib/tokens";
import { buildVarMap, generator, GENERATORS, interpolate, isDynamic, timeZones, unresolvedVariables, utcNow, varState, zonedNow } from "@/lib/variables";

describe("UTC / epoch / UUID generators", () => {
  it("formats UTC time as YYYY-MM-DDTHH:MM:SSZ", () => {
    expect(utcNow(new Date("2026-12-05T14:30:07.123Z"))).toBe("2026-12-05T14:30:07Z");
    expect(GENERATORS.utc.make()).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  });

  it("makes epoch seconds, milliseconds and UUIDs", () => {
    expect(GENERATORS.epoch.make()).toMatch(/^\d{10}$/);
    expect(GENERATORS.epochMs.make()).toMatch(/^\d{13}$/);
    expect(GENERATORS.uuid.make()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it("resolves the new dynamic variables on send", () => {
    const out = interpolate("{{$utcTimestamp}}|{{$epoch}}|{{$epochMs}}", new Map());
    expect(out).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z\|\d{10}\|\d{13}$/);
  });
});

describe("date-times in a chosen time zone", () => {
  const at = new Date("2026-12-05T14:30:07.123Z");

  it("writes ISO 8601 with the zone's offset (Z for UTC)", () => {
    expect(zonedNow("UTC", at)).toBe("2026-12-05T14:30:07Z");
    expect(zonedNow("Asia/Kolkata", at)).toBe("2026-12-05T20:00:07+05:30");
    expect(zonedNow("America/New_York", at)).toBe("2026-12-05T09:30:07-05:00");
    expect(zonedNow("America/New_York", new Date("2026-07-01T12:00:00Z"))).toBe("2026-07-01T08:00:00-04:00"); // daylight saving
    expect(zonedNow("Asia/Kathmandu", at)).toBe("2026-12-05T20:15:07+05:45");
    expect(zonedNow("Pacific/Kiritimati", at)).toBe("2026-12-06T04:30:07+14:00"); // across midnight
  });

  it("the date-time generator follows the zone; the others ignore it", () => {
    expect(generator("utc")).toBe(GENERATORS.utc);
    expect(generator("utc", "UTC")).toBe(GENERATORS.utc);
    expect(generator("utc", "Not/AZone")).toBe(GENERATORS.utc);
    expect(generator("uuid", "Asia/Kolkata")).toBe(GENERATORS.uuid);
    const ist = generator("utc", "Asia/Kolkata");
    expect(ist.label).toBe("Time (Asia/Kolkata)");
    expect(ist.variable).toBe("$datetime:Asia/Kolkata");
    expect(ist.make()).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+05:30$/);
    expect(generatedJsonValue("utc", "dynamic", "string", "Europe/Paris")).toBe('"{{$datetime:Europe/Paris}}"');
    expect(JSON.parse(generatedJsonValue("utc", "fixed", "string", "Asia/Kolkata"))).toMatch(/\+05:30$/);
  });

  it("resolves {{$datetime:Zone}} on send and treats unknown zones as unresolved", () => {
    expect(isDynamic("$datetime:Asia/Kolkata")).toBe(true);
    expect(isDynamic("$datetime:Nowhere/Land")).toBe(false);
    expect(interpolate("{{$datetime:Asia/Kolkata}}", new Map())).toMatch(/\+05:30$/);
    expect(interpolate("{{$datetime:Asia/Kolkata}}", new Map(), { keepDynamic: true })).toBe("{{$datetime:Asia/Kolkata}}");
    expect(unresolvedVariables("{{$datetime:Nowhere/Land}} {{$datetime:UTC}}", new Map())).toEqual(["$datetime:Nowhere/Land"]);
    expect(varState("$datetime:Europe/Paris", new Map())).toBe("dynamic");
  });

  it("lists UTC first, without duplicates", () => {
    const zones = timeZones();
    expect(zones[0]).toBe("UTC");
    expect(zones.filter((z) => z === "UTC")).toHaveLength(1);
    expect(zones).toContain("Asia/Kolkata");
  });
});

describe("variable colours by scope", () => {
  const vars = buildVarMap([
    { scope: "Global", variables: [variable("G", "1"), variable("SHARED", "g")] },
    { scope: "Collection", variables: [variable("C", "2")] },
    { scope: "Environment · Prod", variables: [variable("E", "3"), variable("SHARED", "e")] },
  ]);
  it("reports where each variable is defined", () => {
    expect(varState("G", vars)).toBe("global");
    expect(varState("C", vars)).toBe("collection");
    expect(varState("E", vars)).toBe("environment");
    expect(varState("SHARED", vars)).toBe("environment"); // the winning scope
    expect(varState("$guid", vars)).toBe("dynamic");
    expect(varState("NOPE", vars)).toBe("unresolved");
  });
});

describe("JSON attribute locator", () => {
  const body = `{
  "header": { "msgId": "old", "count": 3 },
  "events": [ { "timestamp": "2020-01-01T00:00:00Z", "id": {{EVENT_ID}}, "ok": true, "n": null } ],
  "weird key": 1
}`;

  it("lists leaf attributes with paths and exact positions", () => {
    const leaves = locateJsonLeaves(body)!;
    expect(leaves.map((l) => l.path)).toEqual([
      "header.msgId",
      "header.count",
      "events[0].timestamp",
      "events[0].id",
      "events[0].ok",
      "events[0].n",
      '["weird key"]',
    ]);
    const ts = leaves.find((l) => l.name === "timestamp")!;
    expect(body.slice(ts.start, ts.end)).toBe('"2020-01-01T00:00:00Z"');
    expect(leaves.find((l) => l.name === "id")!.type).toBe("placeholder");
  });

  it("rejects invalid JSON", () => {
    expect(locateJsonLeaves('{"a": }')).toBeUndefined();
    expect(locateJsonLeaves("not json")).toBeUndefined();
  });

  it("finds the attribute under the caret (on its key or value)", () => {
    const leaves = locateJsonLeaves(body)!;
    expect(leafAt(leaves, body.indexOf('"msgId"') + 2)?.path).toBe("header.msgId");
    expect(leafAt(leaves, body.indexOf("2020"))?.path).toBe("events[0].timestamp");
    expect(leafAt(leaves, 0)).toBeUndefined();
  });

  it("replaces only the chosen attribute, keeping the formatting", () => {
    const leaves = locateJsonLeaves(body)!;
    const msg = leaves.find((l) => l.path === "header.msgId")!;
    const out = replaceLeaf(body, msg, generatedJsonValue("uuid", "dynamic", msg.type));
    expect(out).toBe(body.replace('"msgId": "old"', '"msgId": "{{$randomUUID}}"'));
  });

  it("writes epoch as a number unless the attribute is a string", () => {
    expect(generatedJsonValue("epoch", "fixed", "number")).toMatch(/^\d{10}$/);
    expect(generatedJsonValue("epoch", "fixed", "string")).toMatch(/^"\d{10}"$/);
    expect(generatedJsonValue("epochMs", "dynamic", "number")).toBe("{{$epochMs}}");
    expect(generatedJsonValue("utc", "dynamic", "number")).toBe('"{{$utcTimestamp}}"');
    expect(JSON.parse(generatedJsonValue("utc", "fixed", "string"))).toMatch(/Z$/);
  });
});

describe("token responses", () => {
  it("recognises access_token + expires_in (seconds or ms)", () => {
    expect(tokenFromResponse('{"access_token":"abc","expires_in":1079,"token_type":"Bearer"}')).toEqual({ token: "abc", expiresInMs: 1_079_000 });
    expect(tokenFromResponse('{"access_token":"abc","expires_in":"86399"}')?.expiresInMs).toBe(86_399_000);
    expect(expiresInToMs(86_399_999)).toBe(86_399_999);
  });
  it("ignores other bodies", () => {
    expect(tokenFromResponse('{"access_token":"abc"}')).toBeUndefined();
    expect(tokenFromResponse('{"id":"1"}')).toBeUndefined();
    expect(tokenFromResponse("<html>")).toBeUndefined();
  });
});

describe("inherited header overrides", () => {
  const vars = buildVarMap([{ scope: "Environment", variables: [variable("SANDBOX", "prod")] }]);
  const collectionHeaders = [kv("x-sandbox-name", "{{SANDBOX}}"), kv("x-api-key", "k"), kv("x-gw-ims-org-id", "org")];

  it("changes or drops a collection header for one request only", () => {
    const req = newRequest({
      url: "https://api.test/x",
      headerOverrides: { "x-sandbox-name": { value: "dev" }, "x-api-key": { disabled: true } },
    });
    const p = prepareRequest(req, { vars, effectiveAuth: { type: "none" }, collectionHeaders });
    expect(p.headers).toEqual([
      ["x-sandbox-name", "dev"],
      ["x-gw-ims-org-id", "org"],
    ]);
  });

  it("a request header with the same name still wins", () => {
    const req = newRequest({ url: "https://api.test/x", headers: [kv("X-Sandbox-Name", "qa")], headerOverrides: { "x-sandbox-name": { value: "dev" } } });
    const p = prepareRequest(req, { vars, effectiveAuth: { type: "none" }, collectionHeaders });
    expect(p.headers.find(([k]) => k.toLowerCase() === "x-sandbox-name")?.[1]).toBe("qa");
  });
});
