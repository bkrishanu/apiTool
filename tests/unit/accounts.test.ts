import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { authMode } from "@/lib/server/config";
import {
  decryptJson,
  encryptJson,
  hashSecret,
  newRecoveryCode,
  normalizeRecoveryCode,
  normalizeUsername,
  validatePassword,
  validateUsername,
  verifySecret,
} from "@/lib/server/crypto";
import { readUserSession, signUserSession } from "@/lib/server/session";
import { fileStore } from "@/lib/server/store/file";
import { decideInitialSync, hasLocalWork } from "@/lib/sync";

const ENV_KEYS = ["DATABASE_URL", "POSTGRES_URL", "FERRY_LOCAL_DB", "FERRY_PASSWORD", "FERRY_ENCRYPTION_KEY", "FERRY_SESSION_SECRET"];
let saved: Record<string, string | undefined> = {};
beforeEach(() => {
  saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  for (const k of ENV_KEYS) delete process.env[k];
});
afterEach(() => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe("mode detection", () => {
  it("picks accounts when a database is configured, else password, else open", () => {
    expect(authMode()).toBe("open");
    process.env.FERRY_PASSWORD = "x";
    expect(authMode()).toBe("password");
    process.env.FERRY_LOCAL_DB = "file";
    expect(authMode()).toBe("accounts");
    delete process.env.FERRY_LOCAL_DB;
    process.env.DATABASE_URL = "postgres://example";
    expect(authMode()).toBe("accounts");
  });
});

describe("passwords and recovery codes", () => {
  it("hashes with scrypt and a random salt", async () => {
    const a = await hashSecret("correct horse");
    const b = await hashSecret("correct horse");
    expect(a).toMatch(/^scrypt\$16384\$8\$1\$/);
    expect(a).not.toBe(b);
    expect(await verifySecret("correct horse", a)).toBe(true);
    expect(await verifySecret("wrong horse", a)).toBe(false);
    expect(await verifySecret("x", "garbage")).toBe(false);
  });

  it("creates readable recovery codes and normalises what people type", () => {
    const code = newRecoveryCode();
    expect(code).toMatch(/^[A-Z2-9]{5}(-[A-Z2-9]{5}){3}$/);
    expect(normalizeRecoveryCode(code.toLowerCase().replace(/-/g, " "))).toBe(code);
  });

  it("validates usernames and passwords", () => {
    expect(normalizeUsername("  Alice.Dev ")).toBe("alice.dev");
    expect(validateUsername("alice")).toBeNull();
    expect(validateUsername("al")).toMatch(/3–32/);
    expect(validateUsername("bad name")).not.toBeNull();
    expect(validatePassword("short")).toMatch(/8 characters/);
    expect(validatePassword("long enough")).toBeNull();
  });
});

describe("workspace encryption", () => {
  it("round-trips and binds the data to the user", () => {
    process.env.FERRY_ENCRYPTION_KEY = "a test passphrase";
    const data = { collections: [{ id: "c1", name: "Mine" }], secret: "s3cr3t" };
    const env = encryptJson(data, "usr_1");
    expect(env.startsWith("v1.")).toBe(true);
    expect(env).not.toContain("s3cr3t");
    expect(decryptJson(env, "usr_1")).toEqual(data);
    expect(() => decryptJson(env, "usr_2")).toThrow(); // another user's id fails authentication
    process.env.FERRY_ENCRYPTION_KEY = "a different key";
    expect(() => decryptJson(env, "usr_1")).toThrow();
  });

  it("refuses to run without a key", () => {
    expect(() => encryptJson({}, "u")).toThrow(/FERRY_ENCRYPTION_KEY/);
  });
});

describe("user sessions", () => {
  it("signs, verifies and rejects tampering or expiry", async () => {
    process.env.FERRY_SESSION_SECRET = "session-secret";
    const token = await signUserSession("usr_1", 3);
    expect(await readUserSession(token)).toMatchObject({ uid: "usr_1", sv: 3 });
    const [payload, sig] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ uid: "usr_2", sv: 3, exp: 9999999999 })).toString("base64url");
    expect(await readUserSession(`${forged}.${sig}`)).toBeNull();
    expect(await readUserSession(`${payload}.deadbeef`)).toBeNull();
    expect(await readUserSession(await signUserSession("usr_1", 1, -10))).toBeNull();
    process.env.FERRY_SESSION_SECRET = "rotated";
    expect(await readUserSession(token)).toBeNull();
  });
});

describe("file account store", () => {
  it("creates unique users and saves workspaces with revision checks", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ferry-store-"));
    const store = fileStore(dir);
    const user = { id: "usr_a", username: "alice", passwordHash: "h", recoveryHash: "r", sessionVersion: 1, createdAt: new Date().toISOString() };
    expect(await store.createUser(user)).toBe(true);
    expect(await store.createUser({ ...user, id: "usr_b" })).toBe(false); // username taken
    expect((await store.findUserByName("alice"))?.id).toBe("usr_a");

    expect(await store.getWorkspace("usr_a")).toBeNull();
    const first = await store.putWorkspace("usr_a", 0, "one");
    expect(first).toMatchObject({ ok: true, revision: 1 });
    const stale = await store.putWorkspace("usr_a", 0, "stale");
    expect(stale).toMatchObject({ ok: false, current: { data: "one", revision: 1 } });
    expect(await store.putWorkspace("usr_a", 1, "two")).toMatchObject({ ok: true, revision: 2 });

    await store.updateUser("usr_a", { sessionVersion: 2 });
    expect((await store.findUserById("usr_a"))?.sessionVersion).toBe(2);
    await store.deleteUser("usr_a");
    expect(await store.findUserById("usr_a")).toBeNull();
    expect(await store.getWorkspace("usr_a")).toBeNull();
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe("sync decisions", () => {
  it("decides what to do when a device opens", () => {
    // brand-new account
    expect(decideInitialSync(null, { revision: 0 }, false)).toBe("noop");
    expect(decideInitialSync(null, { revision: 0 }, true)).toBe("push");
    // second laptop, nothing local yet
    expect(decideInitialSync(null, { revision: 4 }, false)).toBe("pull");
    // in sync / local edits only / remote edits only / both
    expect(decideInitialSync({ revision: 4, dirty: false }, { revision: 4 }, true)).toBe("noop");
    expect(decideInitialSync({ revision: 4, dirty: true }, { revision: 4 }, true)).toBe("push");
    expect(decideInitialSync({ revision: 4, dirty: false }, { revision: 6 }, true)).toBe("pull");
    expect(decideInitialSync({ revision: 4, dirty: true }, { revision: 6 }, true)).toBe("conflict");
    // unknown local history but local work exists → let the user choose
    expect(decideInitialSync(null, { revision: 2 }, true)).toBe("conflict");
  });

  it("detects whether a device has any work", () => {
    expect(hasLocalWork({ seeded: false, collections: [], environments: [], history: [] })).toBe(false);
    expect(hasLocalWork({ seeded: true, collections: [], environments: [], history: [] })).toBe(true);
  });
});
