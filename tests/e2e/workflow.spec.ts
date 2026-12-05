import { expect, test, type Page } from "@playwright/test";
import { freshWorkspace, header, importIntoActiveEnvironment, mockProxy } from "./helpers";

const sidebar = (page: Page) => page.getByRole("complementary", { name: "Sidebar" });

async function openLibraryRequest(page: Page, name: RegExp) {
  await page.getByRole("tab", { name: "Collections" }).click();
  await sidebar(page).getByRole("treeitem", { name }).click();
}

async function newBlankEnvironment(page: Page, name: string) {
  await page.getByRole("button", { name: "Active environment" }).click();
  await page.getByRole("menuitem", { name: /^New environment/ }).click();
  await page.getByRole("dialog", { name: "New environment" }).getByRole("textbox").fill(name);
  await page.getByRole("button", { name: "Create" }).click();
}

test("environments get a colour, shown in the top bar while active", async ({ page }) => {
  await freshWorkspace(page);
  await expect(page.locator("[data-env-strip]")).toHaveCount(0);
  await page.getByRole("button", { name: "View environment variables" }).click();
  await page.getByRole("button", { name: "Environment colour" }).click();
  await page.getByRole("radio", { name: "Red" }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Done" }).click();

  await expect(page.locator("[data-env-strip]")).toBeVisible();
  await expect(page.getByRole("button", { name: "Active environment" })).toHaveAttribute("data-env-color", "red");
  // no environment → no colour
  await page.getByRole("button", { name: "Active environment" }).click();
  await page.getByRole("menuitemradio", { name: "No environment" }).click();
  await expect(page.locator("[data-env-strip]")).toHaveCount(0);
});

test("the token timer starts as soon as “Get access token” returns, without another call", async ({ page }) => {
  await mockProxy(page, (req) =>
    req.url.includes("/ims/token/v3") ? { body: { access_token: "tok-from-request", token_type: "bearer", expires_in: 86399 } } : { body: {} },
  );
  await freshWorkspace(page);
  await importIntoActiveEnvironment(page, { CLIENT_ID: "c", CLIENT_SECRET: "s", IMS_ORG: "O@AdobeOrg" });
  // the first-run tab is AEP – Getting Started → Get access token (a plain request with a capture)
  await expect(page.getByLabel("Request name")).toHaveValue(/Get access token/);
  await page.keyboard.press("Control+Enter");
  await expect(page.getByRole("button", { name: "Access token status" })).toContainText("23h 59m");
  await page.getByRole("button", { name: "Access token status" }).click();
  await expect(page.getByText("saved to {{ACCESS_TOKEN}}")).toBeVisible();
});

test("a token from any API (e.g. SFMC) gets a timer in a non-AEP environment", async ({ page }) => {
  const seen = await mockProxy(page, (req) =>
    req.url.endsWith("/v2/token") ? { body: { access_token: "sfmc-token-123456789", token_type: "Bearer", expires_in: 1079, scope: "x" } } : { body: {} },
  );
  await freshWorkspace(page);
  await newBlankEnvironment(page, "SFMC");
  await page.getByRole("button", { name: "Set active" }).click();
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("button", { name: "Access token status" })).toHaveCount(0);

  await page.keyboard.press("Alt+t");
  await page.getByLabel("Request URL").fill("https://mc123.auth.marketingcloudapis.com/v2/token");
  await page.keyboard.press("Control+Enter");
  await expect(page.getByRole("button", { name: "Access token status" })).toContainText("17m");
  expect(seen).toHaveLength(1);
});

test("Save shows whether the request has unsaved changes", async ({ page }) => {
  await freshWorkspace(page);
  const saved = page.getByRole("button", { name: "Saved", exact: true });
  await expect(saved).toBeVisible();
  await page.getByLabel("Request URL").fill("{{IMS_HOST}}/ims/token/v3?changed=1");
  const save = page.getByRole("button", { name: "Save", exact: true });
  await expect(save).toHaveAttribute("data-dirty", "true");
  await page.keyboard.press("Control+s");
  await expect(saved).toBeVisible();
  await expect(save).toHaveCount(0);
});

test("inherited collection headers can be changed or turned off for one request", async ({ page }) => {
  const seen = await mockProxy(page, (req) =>
    req.url.includes("/ims/token/v3") ? { body: { access_token: "t", expires_in: 86399 } } : { body: { sandboxes: [] } },
  );
  await freshWorkspace(page);
  await importIntoActiveEnvironment(page, { CLIENT_ID: "client-1", CLIENT_SECRET: "s", IMS_ORG: "O@AdobeOrg" });
  await openLibraryRequest(page, /List sandboxes/);
  await page.getByRole("tab", { name: /^Headers/ }).click();
  await page.getByRole("button", { name: /headers? inherited from the collection/ }).click();

  const inherited = page.locator("table").first();
  const sandboxRow = inherited.getByRole("row").filter({ hasText: "x-sandbox-name" });
  await sandboxRow.getByLabel("Value", { exact: true }).fill("dev");
  await inherited.getByRole("row").filter({ hasText: "x-api-key" }).getByLabel("Enabled").click();
  await expect(page.getByText("2 changed")).toBeVisible();

  await page.keyboard.press("Control+Enter");
  await expect.poll(() => seen.filter((r) => !r.url.includes("/ims/")).length).toBe(1);
  const call = seen.find((r) => r.url.includes("/sandbox-management/"));
  expect(header(call, "x-sandbox-name")).toBe("dev");
  expect(header(call, "x-api-key")).toBeUndefined();
  expect(header(call, "x-gw-ims-org-id")).toBe("O@AdobeOrg");

  await page.getByRole("button", { name: "Reset x-sandbox-name to the collection value" }).click();
  await expect(sandboxRow.getByLabel("Value", { exact: true })).toHaveValue("{{SANDBOX_NAME}}");
});

test("generate UTC time, epoch and UUID for a chosen param or body attribute", async ({ page }) => {
  await freshWorkspace(page);
  await page.keyboard.press("Alt+t");
  await page.getByLabel("Request URL").fill("https://api.example.com/events?ts=x&id=y");

  // a query param: fixed UTC time (YYYY-MM-DDTHH:MM:SSZ)
  await page.getByRole("button", { name: "Generate value for ts" }).click();
  await page
    .getByRole("menuitem", { name: /^UTC time/ })
    .first()
    .click();
  await expect(page.getByLabel("Request URL")).toHaveValue(/ts=\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z&id=y$/);

  // another param: a new UUID on every send
  await page.getByRole("button", { name: "Generate value for id" }).click();
  await page.getByRole("menuitem", { name: /UUID.*\{\{\$randomUUID\}\}/ }).click();
  await expect(page.getByLabel("Request URL")).toHaveValue(/id=\{\{\$randomUUID\}\}$/);

  // a JSON body attribute
  await page.getByRole("tab", { name: /^Body/ }).click();
  await page.getByText("raw", { exact: true }).click();
  await page.locator(".cm-content").fill('{"event": {"_id": "", "timestamp": 0}}');
  await page.getByRole("button", { name: "Generate a value for a body attribute" }).click();
  await page.getByRole("option", { name: /event\.timestamp/ }).click();
  await page.getByRole("button", { name: "Epoch (seconds)" }).click();
  await expect(page.locator(".cm-content")).toContainText(/"timestamp": \d{10}\}/);
  await page.getByRole("button", { name: "Generate a value for a body attribute" }).click();
  await page.getByRole("option", { name: /event\._id/ }).click();
  await page.getByText("New value on every send").click();
  await page.getByRole("button", { name: "UUID" }).click();
  await expect(page.locator(".cm-content")).toContainText('"_id": "{{$randomUUID}}"');
});

test("a long cURL command keeps the dialog usable and can be saved with a name", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await freshWorkspace(page);
  const longBody = JSON.stringify({ items: Array.from({ length: 400 }, (_, i) => ({ id: i, name: `item-${i}`, note: "x".repeat(20) })) });
  const curl = [
    "curl -X POST 'https://api.example.com/v1/bulk?source=cli'",
    ...Array.from({ length: 30 }, (_, i) => `  -H 'X-Custom-${i}: ${"v".repeat(60)}'`),
    `  --data-raw '${longBody}'`,
  ].join(" \\\n");

  // one Import for everything: a cURL command pasted on its first tab switches to the cURL tab
  await page.getByRole("button", { name: /New/ }).first().click();
  await page.getByRole("menuitem", { name: /^Import/ }).click();
  const dialog = page.getByRole("dialog", { name: "Import" });
  await dialog.locator("textarea").fill(curl);
  await expect(dialog.getByRole("tab", { name: "cURL command" })).toHaveAttribute("aria-selected", "true");
  await expect(dialog.getByLabel("cURL command")).toHaveValue(curl);
  await expect(dialog.locator("[data-curl-preview]")).toContainText("https://api.example.com/v1/bulk?source=cli");

  await dialog.getByLabel("Request name").fill("Bulk upload");
  await dialog.getByText("Save to a collection").click();
  await dialog.getByRole("button", { name: "New collection" }).click();
  await page.getByRole("dialog", { name: "New collection" }).getByRole("textbox").fill("Imported");
  await page.getByRole("button", { name: "Create" }).click();

  const save = dialog.getByRole("button", { name: "Import and save" });
  await expect(save).toBeInViewport();
  await save.click();
  await expect(
    sidebar(page)
      .getByRole("tree", { name: "Imported" })
      .getByRole("treeitem", { name: /Bulk upload/ }),
  ).toBeVisible();
  await expect(page.getByLabel("Request name")).toHaveValue("Bulk upload");
});

test("generated date-times follow the time zone chosen in the same Generate menu", async ({ page }) => {
  await freshWorkspace(page);
  await page.keyboard.press("Alt+t");
  await page.getByLabel("Request URL").fill("https://api.example.com/events?ts=x&at=y");

  await page.getByRole("button", { name: "Generate value for ts" }).click();
  await page.getByRole("menuitem", { name: /^Time zone/ }).hover();
  // a search box narrows the long list of zones
  await page.getByRole("combobox", { name: "Search time zones" }).fill("kathm");
  await expect(page.getByRole("option")).toHaveCount(1);
  await page.getByRole("option", { name: /^Asia\/Kathmandu/ }).click();
  // the menu stays open and its date-time items now use that zone
  await page
    .getByRole("menuitem", { name: /^Time \(Asia\/Kathmandu\)/ })
    .first()
    .click();
  await expect(page.getByLabel("Request URL")).toHaveValue(/ts=\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+05:45&at=y$/);

  // remembered: the next menu offers a dynamic variable for the same zone
  await page.getByRole("button", { name: "Generate value for at" }).click();
  await page.getByRole("menuitem", { name: /\{\{\$datetime:Asia\/Kathmandu\}\}/ }).click();
  await expect(page.getByLabel("Request URL")).toHaveValue(/at=\{\{\$datetime:Asia\/Kathmandu\}\}$/);

  // the body generator shares the setting, and can switch back to UTC
  await page.getByRole("tab", { name: /^Body/ }).click();
  await page.getByText("raw", { exact: true }).click();
  await page.locator(".cm-content").fill('{"timestamp": ""}');
  await page.getByRole("button", { name: "Generate a value for a body attribute" }).click();
  await page.getByRole("option", { name: /timestamp/ }).click();
  await expect(page.getByRole("button", { name: "Time zone" })).toContainText("Asia/Kathmandu");
  await page.getByRole("button", { name: "Time (Asia/Kathmandu)" }).click();
  await expect(page.locator(".cm-content")).toContainText(/"timestamp": "\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+05:45"/);
  await page.getByRole("button", { name: "Generate a value for a body attribute" }).click();
  await page.getByRole("option", { name: /timestamp/ }).click();
  await page.getByRole("button", { name: "Time zone" }).click();
  await page.getByRole("combobox", { name: "Search time zones" }).fill("utc");
  await page.getByRole("option", { name: "UTC", exact: true }).click();
  await page.getByRole("button", { name: "UTC time" }).click();
  await expect(page.locator(".cm-content")).toContainText(/"timestamp": "\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z"/);
});

test("a counter goes up by one on every send and can be reset", async ({ page }) => {
  const seen = await mockProxy(page, () => ({ body: {} }));
  await freshWorkspace(page);
  await page.keyboard.press("Alt+t");
  await page.getByLabel("Request URL").fill("https://api.example.com/people?name=x");
  await page.getByRole("button", { name: "Generate value for name" }).click();
  await page.getByRole("menuitem", { name: /\{\{\$counter\}\}/ }).click();
  await expect(page.getByLabel("Request URL")).toHaveValue("https://api.example.com/people?name={{$counter}}");

  const sendAndExpect = async (n: number) => {
    const before = seen.length;
    // send from the URL field (focus returns to the Generate button after a menu pick, where Enter would reopen it)
    await page.getByLabel("Request URL").press("Control+Enter");
    await expect.poll(() => seen.length).toBe(before + 1);
    expect(seen[seen.length - 1].url).toBe(`https://api.example.com/people?name=${n}`);
  };
  await sendAndExpect(1);
  await sendAndExpect(2);

  await page.getByRole("button", { name: "Generate value for name" }).click();
  await expect(page.getByRole("menuitem", { name: /Reset counter/ })).toContainText("next send: 3");
  await page.getByRole("menuitem", { name: /Reset counter/ }).click();
  await expect(page.getByRole("menuitem", { name: /Reset counter/ })).toContainText("next send: 1");
  await page.keyboard.press("Escape");
  await sendAndExpect(1);
});

test("header values can be picked from a standard list or typed", async ({ page }) => {
  await freshWorkspace(page);
  await page.keyboard.press("Alt+t");
  await page.getByRole("tab", { name: /^Headers/ }).click();
  await page.getByRole("combobox", { name: "Key" }).last().fill("Accept");
  await page.getByRole("button", { name: "Choose a value for Accept" }).click();
  await page.getByRole("menuitemradio", { name: "application/xml", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Value" }).first()).toHaveValue("application/xml");
  // anything else can still be typed
  await page.getByRole("textbox", { name: "Value" }).first().fill("application/vnd.custom+json");
  await expect(page.getByRole("textbox", { name: "Value" }).first()).toHaveValue("application/vnd.custom+json");
});

test("one place to create environments and one Import", async ({ page }) => {
  await freshWorkspace(page);
  // the environment switcher offers a single "New environment…" (no separate AEP / JSON items)
  await page.getByRole("button", { name: "Active environment" }).click();
  await expect(page.getByRole("menuitem", { name: /AEP environment|Import from JSON/ })).toHaveCount(0);
  await page.keyboard.press("Escape");
  // the sidebar's + opens the same dialog, which also leads to Import
  await page.getByRole("tab", { name: "Environments" }).click();
  await sidebar(page).getByRole("button", { name: "New environment" }).click();
  const create = page.getByRole("dialog", { name: "New environment" });
  await create.getByText("Import", { exact: true }).click();
  await create.getByRole("button", { name: "Continue" }).click();
  const imp = page.getByRole("dialog", { name: "Import" });
  await imp.locator("textarea").fill(JSON.stringify({ HOST: "api.example.com" }));
  await imp.getByLabel("Environment name").fill("From JSON");
  await imp.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByRole("button", { name: "Active environment" })).toContainText("From JSON");
  // the request editor's cURL menu only copies; importing lives in Import
  await page.keyboard.press("Alt+t");
  await page.getByRole("button", { name: /cURL/ }).click();
  await expect(page.getByRole("menuitem", { name: /Import/ })).toHaveCount(0);
});

test("the sidebar shrinks its tabs to icons and collapses to a rail instead of hiding", async ({ page }) => {
  await freshWorkspace(page);
  const handle = page.locator("[data-separator]").first();
  const box = (await handle.boundingBox())!;
  // drag the sidebar to its narrowest: every section stays reachable
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(250, box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
  for (const name of ["Collections", "Environments", "History"]) await expect(sidebar(page).getByRole("tab", { name })).toBeInViewport({ ratio: 1 });
  await sidebar(page).getByRole("tab", { name: "History" }).click();
  await expect(sidebar(page).getByText("Requests you send appear here.")).toBeVisible();

  // collapse: a rail of section icons remains, and each one reopens the sidebar on its section
  await sidebar(page).getByRole("button", { name: "Collapse sidebar" }).click();
  await expect(page.locator("[data-sidebar-rail]")).toBeVisible();
  await sidebar(page).getByRole("button", { name: "Environments" }).click();
  await expect(sidebar(page).getByRole("tab", { name: "Environments" })).toHaveAttribute("aria-selected", "true");
  // Ctrl+B toggles between the two
  await page.keyboard.press("Control+b");
  await expect(page.locator("[data-sidebar-rail]")).toBeVisible();
  await page.keyboard.press("Control+b");
  await expect(page.locator("[data-sidebar-rail]")).toHaveCount(0);
});

test("the Sandbox switcher and Tools menu are gone; the DLZ collection is in the library", async ({ page }) => {
  await freshWorkspace(page);
  await expect(page.getByRole("button", { name: "Sandbox", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "AEP tools" })).toHaveCount(0);
  await expect(sidebar(page).getByText("Data Landing Zone (DLZ) API")).toBeVisible();
});
