import { currentUser, jsonError } from "@/lib/server/auth";
import { decryptJson, encryptJson } from "@/lib/server/crypto";
import { getStore } from "@/lib/server/store";

/** Largest workspace accepted (JSON, before compression). Vercel caps request bodies at ~4.5 MB. */
const MAX_WORKSPACE_BYTES = 4 * 1024 * 1024;

/** The signed-in user's workspace: { revision, updatedAt, data } (revision 0 = nothing saved yet). */
export async function GET() {
  const user = await currentUser();
  if (!user) return jsonError(401, "Sign in required.");
  const ws = await getStore()!.getWorkspace(user.id);
  if (!ws) return Response.json({ ok: true, revision: 0, updatedAt: null, data: null }, { headers: { "Cache-Control": "no-store" } });
  return Response.json(
    { ok: true, revision: ws.revision, updatedAt: ws.updatedAt, data: decryptJson(ws.data, user.id) },
    { headers: { "Cache-Control": "no-store" } },
  );
}

/** Save the workspace. `baseRevision` must match the stored one, otherwise 409 with the current copy. */
export async function PUT(req: Request) {
  const user = await currentUser();
  if (!user) return jsonError(401, "Sign in required.");
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > MAX_WORKSPACE_BYTES) return jsonError(413, "Your workspace is too large to sync (over 4 MB).");

  let body: { baseRevision?: unknown; data?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return jsonError(400, "Invalid request.");
  }
  const baseRevision = Number(body.baseRevision);
  if (!Number.isInteger(baseRevision) || baseRevision < 0) return jsonError(400, "baseRevision must be a non-negative integer.");
  if (!body.data || typeof body.data !== "object") return jsonError(400, "data must be an object.");

  const result = await getStore()!.putWorkspace(user.id, baseRevision, encryptJson(body.data, user.id));
  if (result.ok) return Response.json({ ok: true, revision: result.revision, updatedAt: result.updatedAt });
  return Response.json(
    {
      ok: false,
      error: "conflict",
      revision: result.current?.revision ?? 0,
      updatedAt: result.current?.updatedAt ?? null,
      data: result.current ? decryptJson(result.current.data, user.id) : null,
    },
    { status: 409, headers: { "Cache-Control": "no-store" } },
  );
}
