import { cookies } from "next/headers";
import { jsonError, publicUser, startSession } from "@/lib/server/auth";
import { authMode } from "@/lib/server/config";
import { normalizeUsername, verifySecret } from "@/lib/server/crypto";
import { clientIp, rateLimit } from "@/lib/server/rate-limit";
import { expectedSessionToken, gatePassword, SESSION_COOKIE, SESSION_MAX_AGE, timingSafeEqual } from "@/lib/server/session";
import { getStore } from "@/lib/server/store";

// a fixed hash to compare against when the user doesn't exist (keeps timing similar)
const DUMMY_HASH = "scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

export async function POST(req: Request) {
  const rl = rateLimit(`login:${clientIp(req.headers)}`, Number(process.env.FERRY_LOGIN_RATE_LIMIT ?? 10));
  if (!rl.ok) return jsonError(429, `Too many attempts. Try again in ${rl.retryAfterSec}s.`);

  let body: { username?: unknown; password?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return jsonError(400, "Invalid request.");
  }
  const password = String(body.password ?? "");

  /* ---------- personal accounts ---------- */
  if (authMode() === "accounts") {
    const store = getStore()!;
    const username = normalizeUsername(String(body.username ?? ""));
    const user = username ? await store.findUserByName(username) : null;
    const ok = await verifySecret(password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !ok) return jsonError(401, "Incorrect username or password.");
    await startSession(user);
    return Response.json({ ok: true, user: publicUser(user) });
  }

  /* ---------- shared password ---------- */
  const gate = gatePassword();
  if (!gate) return Response.json({ ok: true });
  const enc = new TextEncoder();
  const digest = async (s: string) => Buffer.from(await crypto.subtle.digest("SHA-256", enc.encode(s))).toString("hex");
  if (!timingSafeEqual(await digest(password), await digest(gate))) return jsonError(401, "Incorrect password.");
  const jar = await cookies();
  jar.set(SESSION_COOKIE, await expectedSessionToken(gate), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE,
  });
  return Response.json({ ok: true });
}
