/** Pure helpers for OAuth-style token responses (no store access, so they are unit-testable). */

/** Adobe IMS returns seconds; some older endpoints returned milliseconds. */
export function expiresInToMs(expiresIn: unknown): number | undefined {
  const n = Number(expiresIn);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  return n > 10_000_000 ? n : n * 1000;
}

/** `{ access_token, expires_in }` in a JSON response body (an OAuth-style token response). */
export function tokenFromResponse(body: string): { token: string; expiresInMs: number } | undefined {
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return undefined;
  }
  if (!json || typeof json !== "object") return undefined;
  const j = json as Record<string, unknown>;
  const token = j.access_token ?? j.accessToken;
  const expiresInMs = expiresInToMs(j.expires_in ?? j.expiresIn);
  if (typeof token !== "string" || !token || !expiresInMs) return undefined;
  return { token, expiresInMs };
}
