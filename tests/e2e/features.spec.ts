import { expect, test, type Page } from "@playwright/test";
import { freshWorkspace, header, importIntoActiveEnvironment, mockProxy, type ProxyBody } from "./helpers";

/** IMS answers with a token named after the client id, so tests can tell projects apart. */
function imsToken(req: ProxyBody) {
  const clientId = new URLSearchParams(req.body?.text ?? "").get("client_id");
  return { body: { access_token: `token-${clientId}`, token_type: "bearer", expires_in: 86399 } };
}

const isIms = (req: ProxyBody) => req.url.includes("/ims/token/v3");

async function sendListSandboxes(page: Page) {
  await page.getByRole("tab", { name: "Collections" }).click();
  await page.getByRole("treeitem", { name: /List sandboxes/ }).click();
  await page.keyboard.press("Control+Enter");
  await expect(page.getByRole("region", { name: "Response" }).getByText(/^200/)).toBeVisible();
}

async function variableValue(page: Page, key: string): Promise<string | undefined> {
  return page.evaluate((k) => {
    const keys = [...document.querySelectorAll<HTMLInputElement>('[role="dialog"] input[aria-label="Variable"]')];
    const values = [...document.querySelectorAll<HTMLInputElement>('[role="dialog"] input[aria-label="Value"]')];
    const i = keys.findIndex((el) => el.value === k);
    return i >= 0 ? values[i]?.value : undefined;
  }, key);
}

test("each AEP environment (project) gets and keeps its own access token", async ({ page }) => {
  const seen = await mockProxy(page, (req) => (isIms(req) ? imsToken(req) : { body: { sandboxes: [] } }));
  await freshWorkspace(page);
  await importIntoActiveEnvironment(page, { CLIENT_ID: "proj-a", CLIENT_SECRET: "secret-a", IMS_ORG: "A@AdobeOrg" });

  // a second project, created from the AEP template
  await page.getByRole("button", { name: "Active environment" }).click();
  await page.getByRole("menuitem", { name: /New AEP environment/ }).click();
  await page.getByRole("dialog", { name: "New AEP environment" }).getByRole("textbox").fill("AEP B");
  await page.getByRole("button", { name: "Create" }).click();
  await page.getByRole("button", { name: "Import JSON" }).click();
  await page
    .getByRole("dialog")
    .last()
    .locator("textarea")
    .fill(JSON.stringify({ CLIENT_ID: "proj-b", CLIENT_SECRET: "secret-b", IMS_ORG: "B@AdobeOrg" }));
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("button", { name: "Active environment" })).toContainText("AEP B");

  const apiCalls = () => seen.filter((r) => !isIms(r));
  await sendListSandboxes(page);
  expect(header(apiCalls().at(-1), "Authorization")).toBe("Bearer token-proj-b");
  expect(header(apiCalls().at(-1), "x-gw-ims-org-id")).toBe("B@AdobeOrg");

  // switch to project A: a separate token is fetched and used
  await page.getByRole("button", { name: "Active environment" }).click();
  await page.getByRole("menuitemradio", { name: "AEP", exact: true }).click();
  await page.keyboard.press("Control+Enter");
  await expect.poll(() => header(apiCalls().at(-1), "Authorization")).toBe("Bearer token-proj-a");
  expect(seen.filter(isIms)).toHaveLength(2);

  // back to B: the cached token is reused, no new IMS call
  await page.getByRole("button", { name: "Active environment" }).click();
  await page.getByRole("menuitemradio", { name: "AEP B" }).click();
  await page.keyboard.press("Control+Enter");
  await expect.poll(() => apiCalls().length).toBe(3);
  expect(header(apiCalls().at(-1), "Authorization")).toBe("Bearer token-proj-b");
  expect(seen.filter(isIms)).toHaveLength(2);

  // each environment stores its own token in {{ACCESS_TOKEN}}
  await page.getByRole("button", { name: "View environment variables" }).click();
  expect(await variableValue(page, "ACCESS_TOKEN")).toBe("token-proj-b");
  await page.getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: "Active environment" }).click();
  await page.getByRole("menuitemradio", { name: "AEP", exact: true }).click();
  await page.getByRole("button", { name: "View environment variables" }).click();
  expect(await variableValue(page, "ACCESS_TOKEN")).toBe("token-proj-a");
});

test("sandbox switcher lists sandboxes and sets x-sandbox-name", async ({ page }) => {
  const seen = await mockProxy(page, (req) => {
    if (isIms(req)) return imsToken(req);
    if (req.url.includes("/sandbox-management/?"))
      return {
        body: {
          sandboxes: [
            { name: "prod", title: "Production", type: "production", state: "active" },
            { name: "dev-1", title: "Development 1", type: "development", state: "active" },
          ],
        },
      };
    return { body: {} };
  });
  await freshWorkspace(page);
  await importIntoActiveEnvironment(page, { CLIENT_ID: "proj-a", CLIENT_SECRET: "s", IMS_ORG: "A@AdobeOrg" });

  await page.getByRole("button", { name: "Sandbox", exact: true }).click();
  await page.getByRole("button", { name: /dev-1/ }).click();
  await expect(page.getByRole("button", { name: "Sandbox", exact: true })).toContainText("dev-1");

  await sendListSandboxes(page);
  expect(header(seen.at(-1), "x-sandbox-name")).toBe("dev-1");
});

test("token indicator shows the token lifetime", async ({ page }) => {
  await mockProxy(page, (req) => (isIms(req) ? imsToken(req) : { body: {} }));
  await freshWorkspace(page);
  await importIntoActiveEnvironment(page, { CLIENT_ID: "proj-a", CLIENT_SECRET: "s", IMS_ORG: "A@AdobeOrg" });
  await page.getByRole("button", { name: "Access token status" }).click();
  await expect(page.getByText("none yet — fetched on first send")).toBeVisible();
  await page.getByRole("button", { name: "Get new token" }).click();
  await expect(page.getByText(/valid for 2[34]h/)).toBeVisible();
});

test("Query Service editor submits a batch query and tracks it", async ({ page }) => {
  const seen = await mockProxy(page, (req) => {
    if (isIms(req)) return imsToken(req);
    if (req.method === "POST" && req.url.endsWith("/data/foundation/query/queries")) return { body: { id: "q-123", state: "SUBMITTED" } };
    if (req.url.includes("/queries/q-123")) return { body: { id: "q-123", state: "SUCCESS", rowCount: 5, elapsedTime: 1200, request: { sql: "SELECT 1" } } };
    if (req.url.includes("/queries?")) return { body: { queries: [] } };
    return { body: {} };
  });
  await freshWorkspace(page);
  await importIntoActiveEnvironment(page, { CLIENT_ID: "proj-a", CLIENT_SECRET: "s", IMS_ORG: "A@AdobeOrg" });

  await page.getByRole("button", { name: "AEP tools" }).click();
  await page.getByRole("menuitem", { name: /Query Service editor/ }).click();
  const dialog = page.getByRole("dialog", { name: /Query Service/ });
  await dialog.getByRole("button", { name: /^Run/ }).click();
  await expect(dialog.getByText("SUCCESS").first()).toBeVisible();
  await expect(dialog.getByText("5 rows")).toBeVisible();
  const post = seen.find((r) => r.method === "POST" && r.url.endsWith("/queries"));
  expect(JSON.parse(post!.body!.text!)).toMatchObject({ dbName: "prod:all", sql: "SELECT * FROM my_dataset LIMIT 10;" });
});

test("XDM schema browser lists schemas and shows fields", async ({ page }) => {
  const seen = await mockProxy(page, (req) => {
    if (isIms(req)) return imsToken(req);
    if (req.url.includes("/tenant/schemas?"))
      return {
        body: {
          results: [{ $id: "https://ns.adobe.com/acme/schemas/abc", "meta:altId": "_acme.schemas.abc", title: "Loyalty members" }],
          _page: { next: null },
        },
      };
    if (req.url.includes("/tenant/schemas/"))
      return {
        body: {
          $id: "https://ns.adobe.com/acme/schemas/abc",
          title: "Loyalty members",
          "meta:class": "https://ns.adobe.com/xdm/context/profile",
          properties: { _acme: { type: "object", properties: { loyaltyId: { type: "string", title: "Loyalty ID" } } }, personalEmail: { type: "object" } },
        },
      };
    return { body: {} };
  });
  await freshWorkspace(page);
  await importIntoActiveEnvironment(page, { CLIENT_ID: "proj-a", CLIENT_SECRET: "s", IMS_ORG: "A@AdobeOrg" });

  await page.getByRole("button", { name: "AEP tools" }).click();
  await page.getByRole("menuitem", { name: /XDM schema browser/ }).click();
  const dialog = page.getByRole("dialog", { name: /XDM schema browser/ });
  await dialog.getByRole("button", { name: /Loyalty members/ }).click();
  await expect(dialog.getByText("loyaltyId")).toBeVisible();
  const detail = seen.find((r) => r.url.includes("/tenant/schemas/https"));
  expect(header(detail, "Accept")).toContain("xed-full+json");
});

test("code snippets for several languages", async ({ page }) => {
  await freshWorkspace(page);
  await page.keyboard.press("Alt+t");
  await page.getByLabel("Request URL").fill("https://api.example.com/items?limit=5");
  await page.getByRole("button", { name: "Code snippet" }).click();
  const dialog = page.getByRole("dialog", { name: /Code snippet/ });
  await dialog.getByRole("button", { name: "Python – requests" }).click();
  await expect(dialog.locator(".cm-content")).toContainText('requests.request("GET", url, headers=headers)');
  await dialog.getByRole("button", { name: "Go – net/http" }).click();
  await expect(dialog.locator(".cm-content")).toContainText('http.NewRequest("GET", "https://api.example.com/items?limit=5", nil)');
});

test("import an OpenAPI (YAML) spec as a collection", async ({ page }) => {
  await freshWorkspace(page);
  await page.getByRole("button", { name: /New/ }).first().click();
  await page.getByRole("menuitem", { name: /^Import…/ }).click();
  await page
    .getByRole("dialog")
    .locator("textarea")
    .fill(
      [
        "openapi: 3.0.0",
        "info:",
        "  title: Pet Store",
        "servers:",
        "  - url: https://petstore.example.com/v1",
        "paths:",
        "  /pets:",
        "    get:",
        "      summary: List pets",
      ].join("\n"),
    );
  await expect(page.getByText(/OpenAPI “Pet Store” · 1 requests/)).toBeVisible();
  await page.getByRole("button", { name: "Import", exact: true }).click();
  const sidebar = page.getByRole("complementary", { name: "Sidebar" });
  await expect(sidebar.getByRole("tree", { name: "Pet Store" })).toBeVisible();
  await expect(sidebar.getByRole("treeitem", { name: /List pets/ })).toBeVisible();
});

test("collection runner iterates over a CSV data file", async ({ page }) => {
  await mockProxy(page, (req) => (req.url.endsWith("/users/2") ? { status: 404, body: { error: "not found" } } : { body: { ok: true } }));
  await freshWorkspace(page);

  const postman = {
    info: { name: "Runner demo", schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json" },
    variable: [{ key: "base", value: "https://api.example.com" }],
    item: [
      { name: "Get user", request: { method: "GET", url: "{{base}}/users/{{userId}}" } },
      {
        name: "Log",
        request: { method: "POST", url: "{{base}}/log", body: { mode: "raw", raw: '{"user":"{{userId}}"}', options: { raw: { language: "json" } } } },
      },
    ],
  };
  await page.getByRole("button", { name: /New/ }).first().click();
  await page.getByRole("menuitem", { name: /^Import…/ }).click();
  await page.getByRole("dialog").locator("textarea").fill(JSON.stringify(postman));
  await page.getByRole("button", { name: "Import", exact: true }).click();

  await page.getByRole("button", { name: "Actions for Runner demo" }).click();
  await page.getByRole("menuitem", { name: "Run collection…" }).click();
  const dialog = page.getByRole("dialog", { name: /Run · Runner demo/ });
  await dialog.locator('input[type="file"]').setInputFiles({ name: "users.csv", mimeType: "text/csv", buffer: Buffer.from("userId\n1\n2\n") });
  await expect(dialog.getByText(/users\.csv · 2 rows/)).toBeVisible();
  await dialog.getByRole("button", { name: /Run 4 requests/ }).click();
  await expect(dialog.getByText("3 passed")).toBeVisible();
  await expect(dialog.getByText("1 failed")).toBeVisible();
});

test("the menu of an unopened AEP library collection loads it and offers editing", async ({ page }) => {
  await freshWorkspace(page);
  const tree = page.getByRole("complementary", { name: "Sidebar" }).getByRole("tree", { name: "Schema Registry API" });
  await expect(tree.locator("svg.lucide-lock")).toHaveCount(0);
  await tree.getByRole("button", { name: "Actions for Schema Registry API" }).click();
  await expect(page.getByRole("menuitem", { name: "Add request" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Reset to default" })).toHaveAttribute("data-disabled", "");
});

test("the menu of a library collection near the bottom of the window fits on screen", async ({ page }) => {
  await freshWorkspace(page);
  // like a deployed site: library files take a moment to arrive
  await page.route("**/aep/schema-registry.json", async (route) => {
    await new Promise((r) => setTimeout(r, 800));
    await route.continue();
  });
  const tree = page.getByRole("complementary", { name: "Sidebar" }).getByRole("tree", { name: "Schema Registry API" });
  await tree.getByRole("treeitem").first().hover();
  await page.waitForTimeout(1200); // the time it takes to move to the ⋯ button
  await tree.getByRole("button", { name: "Actions for Schema Registry API" }).click();
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem", { name: "Reset to default" })).toBeVisible();
  const box = (await menu.boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  // every item is shown without scrolling inside the menu
  expect(await menu.evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
});
