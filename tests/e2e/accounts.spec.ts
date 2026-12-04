import { expect, test, type Browser, type Page } from "@playwright/test";
import { freshWorkspace, INVITE_CODE, randomUsername, waitForSaved } from "./helpers";

/** A second browser context behaves like a second laptop: separate cookies and storage. */
async function openLaptop(browser: Browser) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  return { ctx, page: await ctx.newPage() };
}

async function signIn(page: Page, username: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByLabel("Request URL")).toBeVisible({ timeout: 30_000 });
}

async function createCollection(page: Page, name: string) {
  await page.getByRole("button", { name: /New/ }).first().click();
  await page.getByRole("menuitem", { name: "Collection" }).click();
  await page.getByRole("dialog", { name: "New collection" }).getByRole("textbox").fill(name);
  await page.getByRole("button", { name: "Create" }).click();
}

const sidebarTree = (page: Page, name: string) => page.getByRole("complementary", { name: "Sidebar" }).getByRole("tree", { name });

test("sign up in the browser, save the recovery code, land in the workspace", async ({ page }) => {
  const username = randomUsername("ui");
  await page.goto("/");
  await expect(page).toHaveURL(/\/login/);
  await page.getByRole("link", { name: "Create an account" }).click();
  await expect(page).toHaveURL(/\/signup/);
  // Next.js keeps the sign-in page mounted (hidden) after navigating, so work inside the visible form
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Create account" }) });
  await form.getByLabel("Username").fill(username);
  await form.getByLabel("Password", { exact: true }).fill("password123");
  await form.getByLabel("Confirm password").fill("password123");
  await form.getByLabel("Invite code").fill(INVITE_CODE);
  await form.getByRole("button", { name: "Create account" }).click();

  await expect(page.getByText("Save your recovery code")).toBeVisible();
  await expect(page.locator("div[aria-label='Recovery code']")).toHaveText(/^[A-Z2-9]{5}(-[A-Z2-9]{5}){3}$/);
  const cont = page.getByRole("button", { name: "Continue to Ferry" });
  await expect(cont).toBeDisabled();
  await page.getByText("I've saved my recovery code").click();
  await cont.click();

  await expect(page.getByLabel("Request URL")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("button", { name: new RegExp(`^Account: ${username}`) })).toBeVisible();
});

test("a wrong invite code is rejected", async ({ page }) => {
  await page.goto("/signup");
  await page.getByLabel("Username").fill(randomUsername());
  await page.getByLabel("Password", { exact: true }).fill("password123");
  await page.getByLabel("Confirm password").fill("password123");
  await page.getByLabel("Invite code").fill("not-the-code");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /invite code/ })).toHaveText(/invite code isn't valid/);
});

test("collections and environments follow the user to a second laptop", async ({ page, browser }) => {
  const username = randomUsername("sync");
  await freshWorkspace(page, { username, password: "password123" });

  // laptop 1: create a collection and change an environment variable
  await createCollection(page, "Laptop 1 collection");
  await page.getByRole("button", { name: "View environment variables" }).click();
  await page.getByRole("button", { name: "Import JSON" }).click();
  await page
    .getByRole("dialog")
    .last()
    .locator("textarea")
    .fill(JSON.stringify({ CLIENT_ID: "client-from-laptop-1", SANDBOX_NAME: "dev" }));
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await page.getByRole("button", { name: "Done" }).click();
  await waitForSaved(page);

  // laptop 2: sign in → same workspace
  const laptop2 = await openLaptop(browser);
  await signIn(laptop2.page, username, "password123");
  await expect(sidebarTree(laptop2.page, "Laptop 1 collection")).toBeVisible();
  await laptop2.page
    .getByRole("button", { name: "Sandbox", exact: true })
    .waitFor({ state: "visible" })
    .catch(() => undefined);
  await laptop2.page.getByRole("button", { name: "View environment variables" }).click();
  const values = await laptop2.page
    .getByRole("dialog")
    .getByLabel("Value")
    .evaluateAll((els) => (els as HTMLInputElement[]).map((e) => e.value));
  expect(values).toContain("client-from-laptop-1");
  expect(values).toContain("dev");
  await laptop2.page.getByRole("button", { name: "Done" }).click();

  // laptop 2 makes a change → laptop 1 picks it up when it comes back into focus
  await createCollection(laptop2.page, "Made on laptop 2");
  await waitForSaved(laptop2.page);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await page.getByRole("tab", { name: "Collections" }).click(); // laptop 1 last showed Environments
  await expect(sidebarTree(page, "Made on laptop 2")).toBeVisible({ timeout: 15_000 });
  await laptop2.ctx.close();
});

test("users only ever see their own workspace", async ({ page, browser }) => {
  await freshWorkspace(page);
  await createCollection(page, "User 1 private collection");
  await waitForSaved(page);

  const other = await openLaptop(browser);
  await freshWorkspace(other.page); // signs up a different user
  await expect(other.page.getByRole("complementary", { name: "Sidebar" }).getByText("User 1 private collection")).toHaveCount(0);
  const ws = (await (await other.page.request.get("/api/workspace")).json()) as { data: { collections?: { name: string }[] } | null };
  expect(JSON.stringify(ws.data ?? {})).not.toContain("User 1 private collection");
  await other.ctx.close();
});

test("edits on two laptops at once ask which copy to keep", async ({ page, browser }) => {
  const username = randomUsername("conf");
  await freshWorkspace(page, { username, password: "password123" });
  await waitForSaved(page);

  const laptop2 = await openLaptop(browser);
  await signIn(laptop2.page, username, "password123");
  await waitForSaved(laptop2.page);

  // laptop 1 saves first; laptop 2 still has the older copy and then edits too
  await createCollection(page, "From laptop 1");
  await waitForSaved(page);
  await createCollection(laptop2.page, "From laptop 2");

  const dialog = laptop2.page.getByRole("dialog", { name: /changed on another device/ });
  await expect(dialog).toBeVisible({ timeout: 15_000 });
  await dialog.getByRole("button", { name: "Use the other device's copy" }).click();
  await expect(sidebarTree(laptop2.page, "From laptop 1")).toBeVisible();
  await expect(sidebarTree(laptop2.page, "From laptop 2")).toHaveCount(0);
  await laptop2.ctx.close();
});

test("reset a forgotten password with the recovery code", async ({ page }) => {
  const username = randomUsername("rec");
  const res = await page.request.post("/api/auth/signup", { data: { username, password: "old-password", inviteCode: INVITE_CODE } });
  const { recoveryCode } = (await res.json()) as { recoveryCode: string };
  await page.request.post("/api/auth/logout");

  await page.goto("/login");
  await page.getByRole("link", { name: "Forgot password?" }).click();
  await expect(page).toHaveURL(/\/recover/);
  const form = page.locator("form").filter({ has: page.getByRole("button", { name: "Set new password" }) });
  await form.getByLabel("Username").fill(username);
  await form.getByLabel("Recovery code").fill(recoveryCode.toLowerCase());
  await form.getByLabel("New password", { exact: true }).fill("new-password-1");
  await form.getByLabel("Confirm new password").fill("new-password-1");
  await form.getByRole("button", { name: "Set new password" }).click();
  await expect(page.getByText("Save your recovery code")).toBeVisible();
  await expect(page.locator("div[aria-label='Recovery code']")).not.toHaveText(recoveryCode); // a fresh code

  const oldLogin = await page.request.post("/api/auth/login", { data: { username, password: "old-password" } });
  expect(oldLogin.status()).toBe(401);
  const newLogin = await page.request.post("/api/auth/login", { data: { username, password: "new-password-1" } });
  expect(newLogin.ok()).toBeTruthy();
  const reuse = await page.request.post("/api/auth/recover", { data: { username, recoveryCode, newPassword: "another-pass" } });
  expect(reuse.status()).toBe(401); // a recovery code works once
});

test("sign out removes the local copy; signing back in restores it from the account", async ({ page }) => {
  const username = randomUsername("out");
  await freshWorkspace(page, { username, password: "password123" });
  await createCollection(page, "Survives sign-out");
  await waitForSaved(page);

  await page.getByRole("button", { name: /^Account: / }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login/);
  const leftovers = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("ferry-sync:") || k === "ferry:last-user"));
  expect(leftovers).toEqual([]);

  await signIn(page, username, "password123");
  await expect(sidebarTree(page, "Survives sign-out")).toBeVisible();
});

test("protected endpoints need a session", async ({ request }) => {
  expect((await request.get("/api/workspace")).status()).toBe(401);
  expect((await request.post("/api/proxy", { data: {} })).status()).toBe(401);
  expect((await request.post("/api/auth/password", { data: {} })).status()).toBe(401);
});

test("edits to the AEP library are saved per user; new users start from the default", async ({ page, browser }) => {
  const username = randomUsername("lib");
  await freshWorkspace(page, { username, password: "password123" });
  const tree = sidebarTree(page, "AEP – Getting Started");

  // the first-run tab is "Get access token" from the library — edit and save it in place
  const url = page.getByLabel("Request URL");
  const original = await url.inputValue();
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeVisible();
  await url.fill(`${original}?mine=1`);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(tree.getByText("edited", { exact: true })).toBeVisible();
  // it stays in the library section, not under My collections
  await expect(page.getByText("Create a collection to save requests")).toBeVisible();
  await waitForSaved(page);

  // same user on a second laptop sees the edited request
  const laptop2 = await openLaptop(browser);
  await signIn(laptop2.page, username, "password123");
  await expect(laptop2.page.getByLabel("Request URL")).toHaveValue(`${original}?mine=1`);
  await laptop2.ctx.close();

  // a brand-new user gets the untouched default
  const other = await openLaptop(browser);
  await freshWorkspace(other.page);
  await expect(other.page.getByLabel("Request URL")).toHaveValue(original);
  await expect(sidebarTree(other.page, "AEP – Getting Started").getByText("edited", { exact: true })).toHaveCount(0);
  await other.ctx.close();

  // reset brings back the default
  await tree.getByRole("button", { name: "Actions for AEP – Getting Started" }).click();
  await page.getByRole("menuitem", { name: "Reset to default" }).click();
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await expect(url).toHaveValue(original);
  await expect(tree.getByText("edited", { exact: true })).toHaveCount(0);
});
