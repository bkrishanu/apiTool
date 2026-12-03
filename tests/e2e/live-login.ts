import fs from "node:fs";
import { request, type FullConfig } from "@playwright/test";

/** Signs in to a password-protected deployment once and saves the session for all tests. */
export default async function liveLogin(config: FullConfig) {
  const baseURL = config.projects[0].use.baseURL!;
  const storagePath = config.projects[0].use.storageState as string;
  fs.mkdirSync("test-results", { recursive: true });

  const ctx = await request.newContext({ baseURL });
  const status = (await (await ctx.get("/api/auth/status")).json()) as { gated: boolean };
  if (status.gated) {
    const password = process.env.FERRY_E2E_PASSWORD;
    if (!password) throw new Error("This deployment is password-protected: set FERRY_E2E_PASSWORD.");
    const res = await ctx.post("/api/auth/login", { data: { password } });
    if (!res.ok()) throw new Error(`Sign-in failed: HTTP ${res.status()} ${await res.text()}`);
  }
  await ctx.storageState({ path: storagePath });
  await ctx.dispose();
}
