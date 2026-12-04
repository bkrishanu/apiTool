import { jsonError, publicUser, startSession } from "@/lib/server/auth";
import { authMode } from "@/lib/server/config";
import { hashSecret, newRecoveryCode, normalizeRecoveryCode, normalizeUsername, validatePassword, verifySecret } from "@/lib/server/crypto";
import { clientIp, rateLimit } from "@/lib/server/rate-limit";
import { getStore } from "@/lib/server/store";

/** Set a new password with the recovery code. Issues a new recovery code and signs out other sessions. */
export async function POST(req: Request) {
  if (authMode() !== "accounts") return jsonError(404, "Accounts are not enabled on this deployment.");
  const rl = rateLimit(`recover:${clientIp(req.headers)}`, Number(process.env.FERRY_LOGIN_RATE_LIMIT ?? 5), 10 * 60_000);
  if (!rl.ok) return jsonError(429, `Too many attempts. Try again in ${rl.retryAfterSec}s.`);

  let body: { username?: unknown; recoveryCode?: unknown; newPassword?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return jsonError(400, "Invalid request.");
  }
  const newPassword = String(body.newPassword ?? "");
  const invalid = validatePassword(newPassword);
  if (invalid) return jsonError(400, invalid);

  const store = getStore()!;
  const user = await store.findUserByName(normalizeUsername(String(body.username ?? "")));
  const ok = user && (await verifySecret(normalizeRecoveryCode(String(body.recoveryCode ?? "")), user.recoveryHash));
  if (!user || !ok) return jsonError(401, "That username and recovery code don't match.");

  const recoveryCode = newRecoveryCode();
  const updated = {
    ...user,
    passwordHash: await hashSecret(newPassword),
    recoveryHash: await hashSecret(recoveryCode),
    sessionVersion: user.sessionVersion + 1,
  };
  await store.updateUser(user.id, { passwordHash: updated.passwordHash, recoveryHash: updated.recoveryHash, sessionVersion: updated.sessionVersion });
  await startSession(updated);
  return Response.json({ ok: true, user: publicUser(updated), recoveryCode });
}
