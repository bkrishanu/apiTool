import { cookies } from "next/headers";
import { randomUUID } from "node:crypto";
import { readUserSession, SESSION_COOKIE, SESSION_MAX_AGE, signUserSession } from "./session";
import { getStore, type UserRecord } from "./store";

/** The signed-in user (accounts mode), checked against the database. */
export async function currentUser(): Promise<UserRecord | null> {
  const store = getStore();
  if (!store) return null;
  const jar = await cookies();
  const session = await readUserSession(jar.get(SESSION_COOKIE)?.value);
  if (!session) return null;
  const user = await store.findUserById(session.uid);
  // password changes bump sessionVersion, which signs out older sessions
  if (!user || user.sessionVersion !== session.sv) return null;
  return user;
}

export async function startSession(user: UserRecord) {
  const jar = await cookies();
  jar.set(SESSION_COOKIE, await signUserSession(user.id, user.sessionVersion), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE,
  });
}

export async function endSession() {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
}

export function newUserId(): string {
  return `usr_${randomUUID().replace(/-/g, "")}`;
}

export function publicUser(u: UserRecord) {
  return { id: u.id, username: u.username, createdAt: u.createdAt };
}

export function jsonError(status: number, error: string, extra: Record<string, unknown> = {}) {
  return Response.json({ ok: false, error, ...extra }, { status, headers: { "Cache-Control": "no-store" } });
}
