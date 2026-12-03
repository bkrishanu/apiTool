import { connection } from "next/server";
import { gatePassword } from "@/lib/server/session";

/** Lets the UI know whether the password gate is on (to show "Sign out"). Evaluated per request. */
export async function GET() {
  await connection();
  return Response.json({ gated: !!gatePassword() }, { headers: { "Cache-Control": "no-store" } });
}
