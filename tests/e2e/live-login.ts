import fs from "node:fs";
import { request, type FullConfig } from "@playwright/test";

/** Signs in to a password-protected deployment once and saves the session for all tests. */
export default async function liveLogin(config: FullConfig) {
  const baseURL = config.projects[0].use.baseURL!;
  const storagePath = config.projects[0].use.storageState as string;
  fs.mkdirSync("test-results", { recursive: true });

  const ctx = await request.newContext({ baseURL });
  const status = (await (await ctx.get("/api/auth/status")).json()) as { gated: boolean; mode?: string };
  if (status.mode === "accounts") {
    // each test signs up its own throwaway user (needs FERRY_E2E_INVITE = the deployment's invite code)
    if (!process.env.FERRY_E2E_INVITE) throw new Error("This deployment uses personal accounts: set FERRY_E2E_INVITE to its invite code.");
  } else if (status.gated) {
    const password = process.env.FERRY_E2E_PASSWORD;
    if (!password) throw new Error("This deployment is password-protected: set FERRY_E2E_PASSWORD.");
    const res = await ctx.post("/api/auth/login", { data: { password } });
    if (!res.ok()) throw new Error(`Sign-in failed: HTTP ${res.status()} ${await res.text()}`);
  }
  await ctx.storageState({ path: storagePath });
  await ctx.dispose();
}
