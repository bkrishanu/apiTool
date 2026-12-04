import { jsonError, newUserId, publicUser, startSession } from "@/lib/server/auth";
import { accountsConfigProblems, authMode, inviteCode } from "@/lib/server/config";
import { hashSecret, newRecoveryCode, normalizeUsername, validatePassword, validateUsername } from "@/lib/server/crypto";
import { clientIp, rateLimit } from "@/lib/server/rate-limit";
import { timingSafeEqual } from "@/lib/server/session";
import { getStore } from "@/lib/server/store";

/** Create an account (needs the invite code). Returns a one-time recovery code. */
export async function POST(req: Request) {
  if (authMode() !== "accounts") return jsonError(404, "Accounts are not enabled on this deployment.");
  const problems = accountsConfigProblems();
  if (problems.length) return jsonError(503, problems.join(" "));
  const code = inviteCode();
  if (!code) return jsonError(403, "Sign-up is disabled: the owner has not set FERRY_INVITE_CODE.");

  const rl = rateLimit(`signup:${clientIp(req.headers)}`, Number(process.env.FERRY_SIGNUP_RATE_LIMIT ?? 5), 10 * 60_000);
  if (!rl.ok) return jsonError(429, `Too many sign-ups from this network. Try again in ${rl.retryAfterSec}s.`);

  let body: { username?: unknown; password?: unknown; inviteCode?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return jsonError(400, "Invalid request.");
  }
  if (!timingSafeEqual(String(body.inviteCode ?? "").trim(), code)) return jsonError(403, "That invite code isn't valid.");
  const username = normalizeUsername(String(body.username ?? ""));
  const password = String(body.password ?? "");
  const invalid = validateUsername(username) ?? validatePassword(password);
  if (invalid) return jsonError(400, invalid);

  const store = getStore()!;
  const recoveryCode = newRecoveryCode();
  const user = {
    id: newUserId(),
    username,
    passwordHash: await hashSecret(password),
    recoveryHash: await hashSecret(recoveryCode),
    sessionVersion: 1,
    createdAt: new Date().toISOString(),
  };
  if (!(await store.createUser(user))) return jsonError(409, "That username is taken.");
  await startSession(user);
  return Response.json({ ok: true, user: publicUser(user), recoveryCode });
}
