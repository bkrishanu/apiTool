/**
 * Deployment modes
 *  - "accounts": a database is configured → personal accounts with server-side workspaces
 *  - "password": FERRY_PASSWORD is set (no database) → one shared password, browser-only storage
 *  - "open":     nothing configured → no sign-in, browser-only storage (local development)
 */
export type AuthMode = "accounts" | "password" | "open";

export function databaseUrl(): string | undefined {
  return process.env.DATABASE_URL || process.env.POSTGRES_URL || undefined;
}

/** Local development / tests: FERRY_LOCAL_DB=file stores accounts in JSON files instead of Postgres. */
export function fileStoreEnabled(): boolean {
  return !databaseUrl() && process.env.FERRY_LOCAL_DB === "file";
}

export function authMode(): AuthMode {
  if (databaseUrl() || fileStoreEnabled()) return "accounts";
  if (process.env.FERRY_PASSWORD) return "password";
  return "open";
}

export function inviteCode(): string | undefined {
  return process.env.FERRY_INVITE_CODE || undefined;
}

/** Problems that stop accounts mode from working, shown on the sign-in page. */
export function accountsConfigProblems(): string[] {
  if (authMode() !== "accounts") return [];
  const problems: string[] = [];
  if (!process.env.FERRY_ENCRYPTION_KEY) problems.push("FERRY_ENCRYPTION_KEY is not set (needed to encrypt workspaces).");
  return problems;
}

/** Key for signing session cookies. */
export function sessionSigningKey(): string | undefined {
  return process.env.FERRY_SESSION_SECRET || process.env.FERRY_ENCRYPTION_KEY || process.env.FERRY_PASSWORD || undefined;
}
