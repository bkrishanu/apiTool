/**
 * Session cookies. Web Crypto only, so this runs in both the proxy file and route handlers.
 *  - password mode: the cookie is HMAC(secret, password-derived value) — one shared session
 *  - accounts mode: the cookie is a signed token `base64url(json).signature` carrying the user id
 */
import { authMode, sessionSigningKey } from "./config";

export const SESSION_COOKIE = "ferry_session";
export const SESSION_MAX_AGE = 60 * 60 * 24 * 30; // 30 days

/** The shared password (password mode only). */
export function gatePassword(): string | undefined {
  if (authMode() !== "password") return undefined;
  const p = process.env.FERRY_PASSWORD;
  return p && p.length > 0 ? p : undefined;
}

function toHex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function hmac(key: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return toHex(await crypto.subtle.sign("HMAC", k, enc.encode(message)));
}

/** Password-mode token. Changing FERRY_PASSWORD (or FERRY_SESSION_SECRET) signs everyone out. */
export async function expectedSessionToken(password: string): Promise<string> {
  const secret = process.env.FERRY_SESSION_SECRET || password;
  return hmac(secret, `ferry-session:v1:${await hmac("ferry", password)}`);
}

export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/* ---------------- accounts mode ---------------- */

export interface UserSession {
  /** user id */
  uid: string;
  /** session version — must match the user's current one */
  sv: number;
  /** expiry, epoch seconds */
  exp: number;
}

function b64url(s: string): string {
  return btoa(unescape(encodeURIComponent(s)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function fromB64url(s: string): string {
  return decodeURIComponent(escape(atob(s.replace(/-/g, "+").replace(/_/g, "/"))));
}

export async function signUserSession(uid: string, sv: number, maxAgeSec = SESSION_MAX_AGE): Promise<string> {
  const key = sessionSigningKey();
  if (!key) throw new Error("No session signing key configured.");
  const payload = b64url(JSON.stringify({ uid, sv, exp: Math.floor(Date.now() / 1000) + maxAgeSec } satisfies UserSession));
  return `${payload}.${await hmac(key, `ferry-user:${payload}`)}`;
}

/** Verifies the signature and expiry (not the session version — that needs the database). */
export async function readUserSession(token: string | undefined): Promise<UserSession | null> {
  const key = sessionSigningKey();
  if (!token || !key) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig || !timingSafeEqual(sig, await hmac(key, `ferry-user:${payload}`))) return null;
  try {
    const s = JSON.parse(fromB64url(payload)) as UserSession;
    if (typeof s.uid !== "string" || typeof s.sv !== "number" || s.exp * 1000 < Date.now()) return null;
    return s;
  } catch {
    return null;
  }
}

/* ---------------- gate check (used by the proxy file) ---------------- */

export async function isValidSession(cookieValue: string | undefined): Promise<boolean> {
  const mode = authMode();
  if (mode === "open") return true;
  if (mode === "accounts") return !!(await readUserSession(cookieValue));
  const password = gatePassword();
  if (!password) return true;
  if (!cookieValue) return false;
  return timingSafeEqual(cookieValue, await expectedSessionToken(password));
}
