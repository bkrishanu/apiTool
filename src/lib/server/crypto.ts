import { createCipheriv, createDecipheriv, createHash, randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";

function scrypt(password: string, salt: Buffer, keylen: number, opts: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) => scryptCb(password, salt, keylen, opts, (err, key) => (err ? reject(err) : resolve(key))));
}

/* ---------------- passwords & recovery codes ---------------- */

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };

/** Hash a secret with scrypt and a random salt: `scrypt$N$r$p$salt$hash` (base64url). */
export async function hashSecret(secret: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(secret.normalize("NFKC"), salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p, maxmem: 64 * 1024 * 1024 });
  return ["scrypt", SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString("base64url"), hash.toString("base64url")].join("$");
}

export async function verifySecret(secret: string, stored: string): Promise<boolean> {
  const [alg, n, r, p, saltB64, hashB64] = stored.split("$");
  if (alg !== "scrypt" || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, "base64url");
  const actual = await scrypt(secret.normalize("NFKC"), Buffer.from(saltB64, "base64url"), expected.length, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
    maxmem: 64 * 1024 * 1024,
  });
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

const RECOVERY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I

/** A one-time recovery code like `K7QX-M2PA-9TRV-HC4W-ZB8N` (~100 bits). */
export function newRecoveryCode(): string {
  const bytes = randomBytes(20);
  const chars = [...bytes].map((b) => RECOVERY_ALPHABET[b % RECOVERY_ALPHABET.length]).join("");
  return chars.match(/.{5}/g)!.join("-");
}

export function normalizeRecoveryCode(code: string): string {
  const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return clean.match(/.{1,5}/g)?.join("-") ?? "";
}

/* ---------------- workspace encryption (AES-256-GCM) ---------------- */

function encryptionKey(): Buffer {
  const raw = process.env.FERRY_ENCRYPTION_KEY;
  if (!raw) throw new Error("FERRY_ENCRYPTION_KEY is not set.");
  // accept 32-byte hex / base64 keys, otherwise derive a key from the passphrase
  if (/^[0-9a-f]{64}$/i.test(raw)) return Buffer.from(raw, "hex");
  const b64 = Buffer.from(raw, "base64");
  if (b64.length === 32 && /^[A-Za-z0-9+/=_-]+$/.test(raw)) return b64;
  return createHash("sha256").update(`ferry-workspace-key:${raw}`).digest();
}

/** gzip + AES-256-GCM. Format: `v1.<iv>.<tag>.<ciphertext>` (base64url). The user id is bound as AAD. */
export function encryptJson(value: unknown, userId: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  cipher.setAAD(Buffer.from(`ferry:${userId}`));
  const ct = Buffer.concat([cipher.update(gzipSync(Buffer.from(JSON.stringify(value)))), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), ct.toString("base64url")].join(".");
}

export function decryptJson<T = unknown>(envelope: string, userId: string): T {
  const [v, ivB64, tagB64, ctB64] = envelope.split(".");
  if (v !== "v1") throw new Error("Unknown workspace format.");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(ivB64, "base64url"));
  decipher.setAAD(Buffer.from(`ferry:${userId}`));
  decipher.setAuthTag(Buffer.from(tagB64, "base64url"));
  const plain = Buffer.concat([decipher.update(Buffer.from(ctB64, "base64url")), decipher.final()]);
  return JSON.parse(gunzipSync(plain).toString("utf8")) as T;
}

/* ---------------- validation ---------------- */

export const USERNAME_RULE = "3–32 characters: letters, numbers, dot, dash or underscore";

export function normalizeUsername(name: string): string {
  return name.trim().toLowerCase();
}

export function validateUsername(name: string): string | null {
  return /^[a-z0-9][a-z0-9._-]{2,31}$/.test(normalizeUsername(name)) ? null : `Username must be ${USERNAME_RULE}.`;
}

export function validatePassword(pw: string): string | null {
  if (pw.length < 8) return "Password must be at least 8 characters.";
  if (pw.length > 200) return "Password is too long.";
  return null;
}
