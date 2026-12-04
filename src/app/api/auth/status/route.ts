import { connection } from "next/server";
import { currentUser, publicUser } from "@/lib/server/auth";
import { accountsConfigProblems, authMode, inviteCode } from "@/lib/server/config";
import { gatePassword } from "@/lib/server/session";

/** How this deployment signs people in, and who is signed in. Evaluated per request. */
export async function GET() {
  await connection();
  const mode = authMode();
  const body: Record<string, unknown> = { mode, gated: mode !== "open" && (mode === "accounts" || !!gatePassword()) };
  if (mode === "accounts") {
    const problems = accountsConfigProblems();
    body.problems = problems;
    body.signupEnabled = !!inviteCode();
    if (!problems.length) {
      try {
        const user = await currentUser();
        body.user = user ? publicUser(user) : null;
      } catch (e) {
        body.problems = [`Database error: ${(e as Error).message}`];
      }
    }
  }
  return Response.json(body, { headers: { "Cache-Control": "no-store" } });
}
