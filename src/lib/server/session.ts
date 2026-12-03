/** Password gate helpers. Uses Web Crypto so it runs in both the proxy file and route handlers. */

export const SESSION_COOKIE = "ferry_session";
export const SESSION_MAX_AGE = 60 * 60 * 24 * 30; // 30 days

export function gatePassword(): string | undefined {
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

/** Session token = HMAC(secret, "ferry-session:v1"). Changing FERRY_PASSWORD (or FERRY_SESSION_SECRET) signs everyone out. */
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

export async function isValidSession(cookieValue: string | undefined): Promise<boolean> {
  const password = gatePassword();
  if (!password) return true;
  if (!cookieValue) return false;
  return timingSafeEqual(cookieValue, await expectedSessionToken(password));
}
