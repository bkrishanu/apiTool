import { afterEach, describe, expect, it } from "vitest";
import { assertAllowedUrl, BlockedHostError, isBlockedAddress } from "@/lib/server/network-guard";
import { rateLimit } from "@/lib/server/rate-limit";
import { expectedSessionToken, isValidSession, timingSafeEqual } from "@/lib/server/session";
import { getByPath } from "@/lib/response";

describe("network guard (SSRF protection)", () => {
  afterEach(() => {
    delete process.env.FERRY_ALLOW_PRIVATE_NETWORKS;
  });

  it("blocks private, loopback, link-local and metadata addresses", () => {
    for (const ip of [
      "127.0.0.1",
      "10.1.2.3",
      "172.16.0.1",
      "172.31.255.255",
      "192.168.1.1",
      "169.254.169.254",
      "100.64.0.1",
      "0.0.0.0",
      "::1",
      "fd00::1",
      "fe80::1",
      "::ffff:127.0.0.1",
    ]) {
      expect(isBlockedAddress(ip), ip).toBe(true);
    }
  });

  it("allows public addresses", () => {
    for (const ip of ["8.8.8.8", "52.1.2.3", "172.32.0.1", "2606:4700:4700::1111"]) expect(isBlockedAddress(ip), ip).toBe(false);
  });

  it("rejects non-http schemes and local hostnames", () => {
    expect(() => assertAllowedUrl(new URL("file:///etc/passwd"))).toThrow(BlockedHostError);
    expect(() => assertAllowedUrl(new URL("http://localhost:3000"))).toThrow(BlockedHostError);
    expect(() => assertAllowedUrl(new URL("http://[::1]/"))).toThrow(BlockedHostError);
    expect(() => assertAllowedUrl(new URL("http://169.254.169.254/latest/meta-data"))).toThrow(BlockedHostError);
    expect(() => assertAllowedUrl(new URL("https://platform.adobe.io/x"))).not.toThrow();
  });

  it("can be relaxed for local development", () => {
    process.env.FERRY_ALLOW_PRIVATE_NETWORKS = "true";
    expect(() => assertAllowedUrl(new URL("http://localhost:3000"))).not.toThrow();
  });
});

describe("rate limit", () => {
  it("allows up to the limit per window", () => {
    const key = `t-${Math.random()}`;
    expect(rateLimit(key, 2).ok).toBe(true);
    expect(rateLimit(key, 2).ok).toBe(true);
    const third = rateLimit(key, 2);
    expect(third.ok).toBe(false);
    expect(third.retryAfterSec).toBeGreaterThan(0);
  });
});

describe("session", () => {
  afterEach(() => {
    delete process.env.FERRY_PASSWORD;
  });

  it("is open when no password is configured", async () => {
    expect(await isValidSession(undefined)).toBe(true);
  });

  it("validates the signed cookie", async () => {
    process.env.FERRY_PASSWORD = "hunter2";
    const token = await expectedSessionToken("hunter2");
    expect(await isValidSession(token)).toBe(true);
    expect(await isValidSession("forged")).toBe(false);
    expect(await isValidSession(undefined)).toBe(false);
    expect(token).not.toContain("hunter2");
  });

  it("compares in constant time", () => {
    expect(timingSafeEqual("abc", "abc")).toBe(true);
    expect(timingSafeEqual("abc", "abd")).toBe(false);
    expect(timingSafeEqual("abc", "ab")).toBe(false);
  });
});

describe("getByPath (captures)", () => {
  const data = { access_token: "t", data: { items: [{ id: "a" }, { id: "b" }] }, "x-y": { z: 1 } };
  it("reads dot and bracket paths", () => {
    expect(getByPath(data, "access_token")).toBe("t");
    expect(getByPath(data, "data.items[1].id")).toBe("b");
    expect(getByPath(data, "$.data.items.0.id")).toBe("a");
    expect(getByPath(data, '["x-y"].z')).toBe(1);
    expect(getByPath(data, "missing.path")).toBeUndefined();
  });
});
