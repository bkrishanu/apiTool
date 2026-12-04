import { currentUser, jsonError, startSession } from "@/lib/server/auth";
import { hashSecret, validatePassword, verifySecret } from "@/lib/server/crypto";
import { getStore } from "@/lib/server/store";

/** Change the password of the signed-in user. Other sessions are signed out. */
export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return jsonError(401, "Sign in required.");
  let body: { currentPassword?: unknown; newPassword?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return jsonError(400, "Invalid request.");
  }
  if (!(await verifySecret(String(body.currentPassword ?? ""), user.passwordHash))) return jsonError(401, "Your current password is incorrect.");
  const newPassword = String(body.newPassword ?? "");
  const invalid = validatePassword(newPassword);
  if (invalid) return jsonError(400, invalid);
  const updated = { ...user, passwordHash: await hashSecret(newPassword), sessionVersion: user.sessionVersion + 1 };
  await getStore()!.updateUser(user.id, { passwordHash: updated.passwordHash, sessionVersion: updated.sessionVersion });
  await startSession(updated);
  return Response.json({ ok: true });
}
