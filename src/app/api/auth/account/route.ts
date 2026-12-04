import { currentUser, endSession, jsonError } from "@/lib/server/auth";
import { verifySecret } from "@/lib/server/crypto";
import { getStore } from "@/lib/server/store";

/** Delete the signed-in user's account and workspace (password required). */
export async function DELETE(req: Request) {
  const user = await currentUser();
  if (!user) return jsonError(401, "Sign in required.");
  let body: { password?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return jsonError(400, "Invalid request.");
  }
  if (!(await verifySecret(String(body.password ?? ""), user.passwordHash))) return jsonError(401, "Incorrect password.");
  await getStore()!.deleteUser(user.id);
  await endSession();
  return Response.json({ ok: true });
}
