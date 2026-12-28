import path from "node:path";

import { expect, test } from "@playwright/test";

import { logIn, query, seen, signUp, TECHNICAL } from "./helpers";

test.describe.configure({ mode: "serial" });

const EMAIL = "priya@example.test";
const SAMPLES = path.resolve("samples/test-business");

test("signs up, logs in and sees what to do first", async ({ page }) => {
  await signUp(page, "Priya Sharma", EMAIL);
  await logIn(page, EMAIL);

  // Their times are right from the start, without opening Settings.
  expect(
    await query("settings?select=timezone&timezone=eq.Asia/Kolkata"),
  ).toHaveLength(1);
  await expect(seen(page, "0 of 4 steps done")).toBeVisible();
  await expect(seen(page, "Connect your Instagram account")).toBeVisible();
});

test("is told when the password is wrong", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(EMAIL);
  await page.getByLabel("Password").fill("not-the-password");
  await page.getByRole("button", { name: "Log in" }).click();

  await expect(seen(page, /password/i).last()).toBeVisible();
  await expect(page).toHaveURL("/login");
});

test("adds a brand, a product and files", async ({ page }) => {
  await logIn(page, EMAIL);
  await page.getByRole("link", { name: "Add your brand" }).click();
  await page.getByLabel("Brand name").fill("Mitti & Co.");
  await page.getByLabel("About your brand").fill("Handmade pottery.");
  await page.getByRole("button", { name: "Save brand" }).click();
  await expect
    .poll(() => query("knowledge_base?kind=eq.brand_profile&select=title"))
    .toEqual([{ title: "Mitti & Co." }]);

  await page.goto("/dashboard/knowledge?tab=product");
  await seen(page, "Add one product").click();
  await page.getByLabel("Product", { exact: true }).fill("Blue mug");
  await page.getByLabel("Price").fill("₹349");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(seen(page, "Blue mug")).toBeVisible();

  await page
    .locator("main:visible input[type='file']")
    .setInputFiles(path.join(SAMPLES, "products.xlsx"));
  await expect(seen(page, "4 products", true)).toBeVisible();

  await page.goto("/dashboard/knowledge?tab=policy");
  await page
    .locator("main:visible input[type='file']")
    .setInputFiles([
      path.join(SAMPLES, "return-policy.pdf"),
      path.join(SAMPLES, "shipping-policy.pdf"),
    ]);
  await expect(seen(page, "Document", true)).toHaveCount(2);

  await page.goto("/dashboard");
  await expect(seen(page, "2 of 4 steps done")).toBeVisible();
});

test("never sees technical details or the admin's pages", async ({ page }) => {
  await logIn(page, EMAIL);
  for (const screen of [
    "",
    "/inbox",
    "/conversations",
    "/knowledge",
    "/knowledge?tab=product",
    "/insights",
    "/settings",
  ]) {
    await page.goto(`/dashboard${screen}`);
    await expect(page.locator("main:visible .animate-pulse")).toHaveCount(0);
    // The page's source too, not only what is drawn on the screen.
    expect(await page.locator("body").innerText(), screen).not.toMatch(
      TECHNICAL,
    );
  }
  for (const screen of ["clients", "usage", "system", "testing"]) {
    await page.goto(`/dashboard/admin/${screen}`);
    await expect(seen(page, "We couldn't find that page")).toBeVisible();
  }
});

test("finds every section on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await logIn(page, EMAIL);
  const bar = page.getByRole("navigation", { name: "Main" });
  for (const [name, title] of [
    ["Inbox", "Inbox"],
    ["Chats", "Conversations"],
    ["Knowledge", "Knowledge base"],
    ["Settings", "Settings"],
    ["Home", "Hello, Priya"],
  ] as const) {
    await bar.getByRole("link", { name }).click();
    await expect(page.locator("h1:visible")).toContainText(title);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow, `${name} scrolls sideways`).toBeLessThanOrEqual(0);
  }
});

test("needs to be logged in", async ({ page }) => {
  await page.goto("/dashboard/inbox");
  await expect(page).toHaveURL(/\/login/);
});
