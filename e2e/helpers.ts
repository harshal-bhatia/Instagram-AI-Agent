import { expect, type Page } from "@playwright/test";

import { GEMINI_PORT, PASSWORD, SECRET_KEY, SUPABASE_URL } from "./settings";

export const seen = (page: Page, text: string | RegExp, exact = false) =>
  page.getByText(text, { exact }).filter({ visible: true });

export async function logIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL("/dashboard");
}

export async function signUp(page: Page, name: string, email: string) {
  await page.goto("/signup");
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(
    page.getByRole("heading", { name: "Check your email" }),
  ).toBeVisible();
}

export async function query<T = Record<string, unknown>>(
  path: string,
): Promise<T[]> {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    headers: { authorization: `Bearer ${SECRET_KEY}` },
  });
  if (!response.ok) throw new Error(await response.text());
  return (await response.json()) as T[];
}

export async function lastPrompt(): Promise<string> {
  const response = await fetch(`http://127.0.0.1:${GEMINI_PORT}/last-prompt`);
  return response.text();
}

export const TECHNICAL =
  /\btokens?\b|% conf|gemini|inngest|supabase|webhook|\.env|embedding|System health|Test tools/i;
