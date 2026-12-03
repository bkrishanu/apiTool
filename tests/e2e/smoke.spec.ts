import { expect, test, type Page, type Route } from "@playwright/test";

/**
 * Smoke tests for the core flows. The /api/proxy endpoint is mocked so the tests are
 * deterministic and need no network access or Adobe credentials.
 */

type ProxyBody = { method: string; url: string; headers: [string, string][]; body: { type: string; text?: string } | null };

function b64(s: string) {
  return Buffer.from(s).toString("base64");
}

async function mockProxy(page: Page, handler: (req: ProxyBody) => { status?: number; body?: unknown; headers?: [string, string][] }) {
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
        statusText: r.status === 401 ? "Unauthorized" : "OK",
        headers: r.headers ?? [["content-type", "application/json"]],
        sentHeaders: [["Host", new URL(req.url).host], ...req.headers],
        body: b64(text),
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

async function freshWorkspace(page: Page) {
  await page.goto("/");
  await expect(page.getByLabel("Request URL")).toBeVisible({ timeout: 30_000 });
}

test.beforeEach(async ({ context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
});

test("first run seeds the AEP environment and opens the token request", async ({ page }) => {
  await freshWorkspace(page);
  await expect(page.getByRole("button", { name: "Active environment" })).toContainText("AEP");
  await expect(page.getByLabel("Request name")).toHaveValue("Get access token (OAuth Server-to-Server)");
  await expect(page.getByText("AEP API library", { exact: false })).toBeVisible();
});

test("send a request and inspect response, headers and the sent request", async ({ page }) => {
  const seen = await mockProxy(page, () => ({
    body: { hello: "world" },
    headers: [
      ["content-type", "application/json"],
      ["x-request-id", "abc-123"],
    ],
  }));
  await freshWorkspace(page);

  await page.keyboard.press("Alt+t");
  const url = page.getByLabel("Request URL");
  await url.fill("https://api.example.com/items?limit=5");
  await page.getByRole("tab", { name: /^Headers/ }).click();
  await page.getByLabel("Key").last().fill("X-Custom");
  // typing in the trailing blank row turns it into a real row (the first one)
  await page.getByLabel("Value").first().fill("{{SANDBOX_NAME}}");
  await page.keyboard.press("Control+Enter");

  await expect(page.getByText("200 OK")).toBeVisible();
  await expect(page.getByText('"hello"')).toBeVisible();
  expect(seen[0].url).toBe("https://api.example.com/items?limit=5");
  expect(seen[0].headers).toContainEqual(["X-Custom", "prod"]); // resolved from the AEP environment

  const response = page.getByRole("region", { name: "Response" });
  await response.getByRole("tab", { name: /^Headers/ }).click();
  await expect(response.getByText("abc-123")).toBeVisible();

  await response.getByRole("tab", { name: /^Request$/ }).click();
  await expect(response.getByText("Request headers sent")).toBeVisible();
  await expect(response.getByRole("cell", { name: "X-Custom", exact: true }).first()).toBeVisible();

  // history
  await page.getByRole("tab", { name: "History" }).click();
  await expect(page.getByRole("complementary", { name: "Sidebar" }).getByText("api.example.com/items?limit=5")).toBeVisible();
});

test("copy as cURL", async ({ page }) => {
  await freshWorkspace(page);
  await page.keyboard.press("Alt+t");
  await page.getByLabel("Request URL").fill("https://api.example.com/v1/things");
  await page.getByRole("button", { name: /cURL/ }).click();
  await page.getByRole("menuitem", { name: /With values resolved/ }).click();
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  expect(clip).toContain("curl https://api.example.com/v1/things");
});

test("pasting a cURL command into the URL bar imports it", async ({ page }) => {
  await freshWorkspace(page);
  await page.keyboard.press("Alt+t");
  await page.getByLabel("Request URL").fill(`curl -X PUT 'https://api.example.com/x' -H 'Accept: application/json' -d '{"a":1}'`);
  await expect(page.getByLabel("HTTP method")).toContainText("PUT");
  await expect(page.getByLabel("Request URL")).toHaveValue("https://api.example.com/x");
});

test("import environment variables from JSON", async ({ page }) => {
  await freshWorkspace(page);
  await page.getByRole("button", { name: /New/ }).first().click();
  await page.getByRole("menuitem", { name: /^Import…/ }).click();
  await page
    .getByRole("dialog")
    .locator("textarea")
    .fill(JSON.stringify({ BASE_URL: "https://api.test", API_TOKEN: "t0k3n" }));
  await expect(page.getByText("Flat JSON object · 2 variables")).toBeVisible();
  await page.getByLabel("Environment name").fill("Staging");
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByRole("button", { name: "Active environment" })).toContainText("Staging");
});

test("AEP request fetches an IMS token automatically and sends the Adobe headers", async ({ page }) => {
  const seen = await mockProxy(page, (req) => {
    if (req.url.includes("/ims/token/v3")) return { body: { access_token: "ims-token-xyz", token_type: "bearer", expires_in: 86399 } };
    return { body: { children: [] } };
  });
  await freshWorkspace(page);

  // fill in credentials through a JSON import into the AEP environment
  await page.getByRole("button", { name: "View environment variables" }).click();
  await page.getByRole("button", { name: "Import JSON" }).click();
  await page
    .getByRole("dialog")
    .last()
    .locator("textarea")
    .fill(JSON.stringify({ CLIENT_ID: "my-client", CLIENT_SECRET: "my-secret", IMS_ORG: "ORG@AdobeOrg" }));
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await page.getByRole("button", { name: "Done" }).click();

  // open "List sandboxes" from the Getting Started collection and send it
  await page.getByRole("tab", { name: "Collections" }).click();
  await page.getByRole("treeitem", { name: /List sandboxes/ }).click();
  await page.keyboard.press("Control+Enter");
  await expect(page.getByText("200 OK")).toBeVisible();

  const token = seen.find((r) => r.url.includes("/ims/token/v3"));
  expect(token?.body?.text).toContain("client_id=my-client");
  const api = seen.find((r) => r.url.includes("/sandbox-management/sandboxes"));
  expect(api?.url).toBe("https://platform.adobe.io/data/foundation/sandbox-management/sandboxes");
  expect(api?.headers).toEqual(
    expect.arrayContaining([
      ["Authorization", "Bearer ims-token-xyz"],
      ["x-api-key", "my-client"],
      ["x-gw-ims-org-id", "ORG@AdobeOrg"],
      ["x-sandbox-name", "prod"],
    ]),
  );
  await expect(page.getByText("Fetched a new access token.")).toBeVisible();
});

test("save a scratch request into a new collection", async ({ page }) => {
  await freshWorkspace(page);
  await page.keyboard.press("Alt+t");
  await page.getByLabel("Request URL").fill("https://api.example.com/health");
  await page.keyboard.press("Control+s");
  const dialog = page.getByRole("dialog", { name: "Save request" });
  await dialog.getByLabel("Request name").fill("Health check");
  await dialog.getByRole("button", { name: "New collection" }).click();
  await page.getByRole("dialog", { name: "New collection" }).getByRole("textbox").fill("My API");
  await page.getByRole("button", { name: "Create" }).click();
  await dialog.getByRole("button", { name: "Save", exact: true }).click();

  const sidebar = page.getByRole("complementary", { name: "Sidebar" });
  await expect(sidebar.getByRole("tree", { name: "My API" })).toBeVisible();
  await expect(sidebar.getByRole("treeitem", { name: /Health check/ })).toBeVisible();
  await expect(page.getByRole("tab", { name: /Health check/ })).toBeVisible();
});
