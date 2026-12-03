import { cookies } from "next/headers";
import { clientIp, rateLimit } from "@/lib/server/rate-limit";
import { expectedSessionToken, gatePassword, SESSION_COOKIE, SESSION_MAX_AGE, timingSafeEqual } from "@/lib/server/session";

export async function POST(req: Request) {
  const password = gatePassword();
  if (!password) return Response.json({ ok: true });

  const rl = rateLimit(`login:${clientIp(req.headers)}`, 10);
  if (!rl.ok) return Response.json({ ok: false, error: `Too many attempts. Try again in ${rl.retryAfterSec}s.` }, { status: 429 });

  let supplied = "";
  try {
    supplied = String(((await req.json()) as { password?: unknown }).password ?? "");
  } catch {
    return Response.json({ ok: false, error: "Invalid request." }, { status: 400 });
  }

  const enc = new TextEncoder();
  const digest = async (s: string) => Buffer.from(await crypto.subtle.digest("SHA-256", enc.encode(s))).toString("hex");
  if (!timingSafeEqual(await digest(supplied), await digest(password))) {
    return Response.json({ ok: false, error: "Incorrect password." }, { status: 401 });
  }

  const jar = await cookies();
  jar.set(SESSION_COOKIE, await expectedSessionToken(password), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE,
  });
  return Response.json({ ok: true });
}
