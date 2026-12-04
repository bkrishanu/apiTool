import { expect, type Page, type Route } from "@playwright/test";

export type ProxyBody = { method: string; url: string; headers: [string, string][]; body: { type: string; text?: string } | null };
export type MockReply = { status?: number; body?: unknown; headers?: [string, string][] };

/** Replace /api/proxy with a deterministic handler and record every request it receives. */
export async function mockProxy(page: Page, handler: (req: ProxyBody) => MockReply) {
  const seen: ProxyBody[] = [];
  await page.route("**/api/proxy", async (route: Route) => {
    const req = route.request().postDataJSON() as ProxyBody;
    seen.push(req);
    const r = handler(req);
    const text = typeof r.body === "string" ? r.body : JSON.stringify(r.body ?? {});
    await route.fulfill({
      json: {
        ok: true,
        status: r.status ?? 200,
        statusText: (r.status ?? 200) >= 400 ? "Error" : "OK",
        headers: r.headers ?? [["content-type", "application/json"]],
        sentHeaders: [["Host", new URL(req.url).host], ...req.headers],
        body: Buffer.from(text).toString("base64"),
        size: text.length,
        truncated: false,
        timeMs: 42,
        finalUrl: req.url,
        redirects: [],
      },
    });
  });
  return seen;
}

export function header(req: ProxyBody | undefined, name: string): string | undefined {
  return req?.headers.find(([k]) => k.toLowerCase() === name.toLowerCase())?.[1];
}

export const INVITE_CODE = process.env.FERRY_E2E_INVITE ?? "e2e-invite";

export function randomUsername(prefix = "user") {
  return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * Open the app with an empty workspace. On deployments with personal accounts this signs up a
 * brand-new user (cookies are shared with the page's browser context).
 */
export async function freshWorkspace(page: Page, opts: { username?: string; password?: string } = {}) {
  const status = (await (await page.request.get("/api/auth/status")).json()) as { mode: string; user?: unknown };
  if (status.mode === "accounts" && !status.user) {
    const res = await page.request.post("/api/auth/signup", {
      data: { username: opts.username ?? randomUsername(), password: opts.password ?? "password123", inviteCode: INVITE_CODE },
    });
    expect(res.ok(), await res.text()).toBeTruthy();
  }
  await page.goto("/");
  await expect(page.getByLabel("Request URL")).toBeVisible({ timeout: 30_000 });
}

/** Wait until the account menu reports that everything is saved to the server. */
export async function waitForSaved(page: Page) {
  await expect(page.getByRole("button", { name: /^Account: .* — All changes saved$/ })).toBeVisible({ timeout: 20_000 });
}

/** Merge JSON variables into the active environment through the UI. */
export async function importIntoActiveEnvironment(page: Page, vars: Record<string, string>) {
  await page.getByRole("button", { name: "View environment variables" }).click();
  await page.getByRole("button", { name: "Import JSON" }).click();
  await page.getByRole("dialog").last().locator("textarea").fill(JSON.stringify(vars));
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await page.getByRole("button", { name: "Done" }).click();
}
