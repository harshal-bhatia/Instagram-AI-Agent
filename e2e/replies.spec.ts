import { expect, test, type Page } from "@playwright/test";

import {
  createLinkSigner,
  REVIEW_LINK_TTL_MS,
} from "../src/server/notifications/links";
import { lastPrompt, logIn, query, seen, signUp } from "./helpers";
import { ADMIN, TOKEN_ENCRYPTION_KEY } from "./settings";

test.describe.configure({ mode: "serial" });

async function receive(page: Page, text: string, channel = "Direct message") {
  await page.goto("/dashboard/admin/testing");
  await page.getByRole("radio", { name: channel }).check();
  await page
    .getByRole("textbox", { name: "What the customer writes" })
    .fill(text);
  await page.getByRole("button", { name: "Send test message" }).click();
  await expect(
    page.getByRole("link", { name: "Open the Inbox" }),
  ).toBeVisible();
}

const reply = (page: Page) =>
  page.getByRole("textbox", { name: /^Reply\. You can change/ });

type Draft = {
  id: string;
  status: string;
  draft_text: string;
  edited_text: string | null;
  intent: string;
};
const newestDraft = async () =>
  (await query<Draft>("drafts?order=created_at.desc&limit=1"))[0];

test("the admin creates a test account", async ({ page }) => {
  await logIn(page, ADMIN);
  await page
    .getByRole("navigation", { name: "Admin" })
    .getByRole("link", { name: "Test tools" })
    .click();
  await page.getByRole("button", { name: "Create the test account" }).click();
  await expect(seen(page, "Ready", true)).toBeVisible();
});

test("a reply is written, approved and sent", async ({ page }) => {
  await logIn(page, ADMIN);
  await page.goto("/dashboard/knowledge?tab=product");
  await seen(page, "Add one product").click();
  await page.getByLabel("Product", { exact: true }).fill("Blue mug");
  await page.getByLabel("Price").fill("₹349");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(seen(page, "Blue mug")).toBeVisible();

  await receive(page, "Hi! What's the price of the blue mug?");
  await page.goto("/dashboard/inbox");

  // It appears by itself, without reloading the page.
  await expect(reply(page)).toHaveValue(/blue mug is ₹349/, {
    timeout: 45_000,
  });
  await expect(seen(page, "Please check this one.")).toHaveCount(0);
  await page.getByRole("button", { name: "Approve and send" }).click();

  await expect.poll(async () => (await newestDraft())?.status).toBe("sent");
  await page.goto("/dashboard/conversations");
  await page.locator("main:visible li a").first().click();
  await expect(seen(page, /Sent by you as a DM/)).toBeVisible();
});

test("a complaint is marked for checking, and an edit is sent", async ({
  page,
}) => {
  await logIn(page, ADMIN);
  await receive(page, "My order arrived broken. I want a refund.");
  await page.goto("/dashboard/inbox");

  await expect(reply(page)).toBeVisible({ timeout: 45_000 });
  await expect(seen(page, "Please check this one.")).toBeVisible();
  await reply(page).fill("So sorry! We'll send a new one today.");
  await page.getByRole("button", { name: "Send my version" }).click();

  await expect.poll(async () => (await newestDraft())?.status).toBe("sent");
  expect(await newestDraft()).toMatchObject({
    intent: "complaint",
    edited_text: "So sorry! We'll send a new one today.",
  });
});

test("a comment's reply can be rejected", async ({ page }) => {
  await logIn(page, ADMIN);
  await receive(page, "How much for two?", "Comment on a reel");
  await page.goto("/dashboard/inbox");

  await expect(reply(page)).toBeVisible({ timeout: 45_000 });
  await page.getByRole("button", { name: "Reject" }).click();
  await expect.poll(async () => (await newestDraft())?.status).toBe("rejected");
});

test("a reply is approved from the email's link, logged out", async ({
  page,
  browser,
}) => {
  await logIn(page, ADMIN);
  await receive(page, "What's the price with delivery?");
  await expect
    .poll(async () => (await newestDraft())?.status, { timeout: 45_000 })
    .toBe("pending");
  const { id } = (await newestDraft())!;
  const token = createLinkSigner(TOKEN_ENCRYPTION_KEY).sign(
    id,
    new Date(Date.now() + REVIEW_LINK_TTL_MS),
  );

  const visitor = await browser.newPage();
  await visitor.goto(`/review/${token}?do=approve`);
  await expect(seen(visitor, "Send this reply?")).toBeVisible();
  // Opening the link decides nothing: email scanners open links too.
  expect((await newestDraft())?.status).toBe("pending");
  await visitor.getByRole("button", { name: "Confirm and send" }).click();
  await expect.poll(async () => (await newestDraft())?.status).toBe("sent");

  await visitor.goto(`/review/${token.slice(0, -2)}xx?do=approve`);
  await expect(seen(visitor, "This link doesn't work")).toBeVisible();
  await visitor.close();
});

test("another client can't see any of it", async ({ page }) => {
  await signUp(page, "Ravi Kumar", "ravi@example.test");
  await logIn(page, "ravi@example.test");
  const conversations = await query<{ id: string }>("conversations?select=id");
  expect(conversations.length).toBeGreaterThan(0);

  for (const { id } of conversations) {
    await page.goto(`/dashboard/conversations/${id}`);
    await expect(seen(page, "We couldn't find that page")).toBeVisible();
  }
  await page.goto("/dashboard/conversations");
  await expect(seen(page, "No conversations yet")).toBeVisible();
});

test("Insights counts what happened", async ({ page }) => {
  await logIn(page, ADMIN);
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Insights" })
    .click();
  await expect(page.getByRole("heading", { name: "Insights" })).toBeVisible();
  const main = page.locator("main:visible");
  await expect(main).toContainText("Complaint");
  await expect(main).toContainText("Price question");

  const tile = (name: string) =>
    main
      .locator("dl > div")
      .filter({ has: page.getByText(name, { exact: true }), visible: true });
  await expect(tile("Messages")).toContainText("4");
  await expect(tile("Replies sent")).toContainText("3");

  // The chart can be read with the keyboard, starting from today.
  await page.getByRole("group", { name: "Messages per day" }).focus();
  await page.keyboard.press("ArrowLeft");
  await expect(main.locator('[aria-live="polite"]').first()).toContainText(
    "3 DMs, 1 Comments",
  );

  await page.goto("/dashboard/admin/usage");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Usage");
});

test("the AI is told what the reel shows", async ({ page }) => {
  await logIn(page, ADMIN);
  const before = (await newestDraft())?.id;
  await page.goto("/dashboard/admin/testing");
  await page.getByRole("radio", { name: "Comment on a reel" }).check();
  await page
    .getByRole("textbox", { name: "What the reel shows (its caption)" })
    .fill("Our new blue mug, handmade in Jaipur");
  await page
    .getByRole("textbox", { name: "What the customer writes" })
    .fill("is this available?");
  await page.getByRole("button", { name: "Send test message" }).click();

  await expect
    .poll(async () => (await newestDraft())?.id, { timeout: 45_000 })
    .not.toBe(before);
  expect(await lastPrompt()).toContain(
    "<post_caption>\nOur new blue mug, handmade in Jaipur\n</post_caption>",
  );
});

test("the AI knows what the owner wrote in the Instagram app", async ({
  page,
}) => {
  await logIn(page, ADMIN);
  await page.goto("/dashboard/admin/testing");
  await page
    .getByRole("radio", { name: "Your own reply, typed in Instagram" })
    .check();
  await page
    .getByRole("textbox", { name: "What you write" })
    .fill("We also have it in green!");
  await page.getByRole("button", { name: "Send test message" }).click();
  await expect(seen(page, /Your reply was saved/)).toBeVisible();

  const before = (await newestDraft())?.id;
  await receive(page, "nice, how much is the green one?");
  await expect
    .poll(async () => (await newestDraft())?.id, { timeout: 45_000 })
    .not.toBe(before);
  expect(await lastPrompt()).toMatch(
    /Brand: We also have it in green!\nCustomer: nice, how much|Brand: We also have it in green![\s\S]*<customer_message>\nnice, how much is the green one\?/,
  );

  await page.goto("/dashboard/conversations");
  await page
    .locator("main:visible li a")
    .filter({ has: page.getByText("DM", { exact: true }) })
    .first()
    .click();
  await expect(seen(page, "We also have it in green!")).toBeVisible();
  await expect(seen(page, /Sent by you in the Instagram app/)).toBeVisible();
});

test("warns when the owner already answered in the Instagram app", async ({
  page,
}) => {
  await logIn(page, ADMIN);
  const before = (await newestDraft())?.id;
  await receive(page, "do you deliver on sundays?");
  await expect
    .poll(async () => (await newestDraft())?.id, { timeout: 45_000 })
    .not.toBe(before);

  await page.goto("/dashboard/admin/testing");
  await page
    .getByRole("radio", { name: "Your own reply, typed in Instagram" })
    .check();
  await page
    .getByRole("textbox", { name: "What you write" })
    .fill("Yes, we deliver on Sundays!");
  await page.getByRole("button", { name: "Send test message" }).click();
  await expect(seen(page, /Your reply was saved/)).toBeVisible();

  await page.goto("/dashboard/inbox");
  const card = page
    .locator('main:visible [data-slot="card"]')
    .filter({ hasText: "do you deliver on sundays?" });
  await expect(
    card.getByText("You already replied in the Instagram app."),
  ).toBeVisible();
});

test("replies to one customer can be stopped, without using the AI", async ({
  page,
}) => {
  await logIn(page, ADMIN);
  await page.goto("/dashboard/conversations");
  await page
    .locator("main:visible li a")
    .filter({ has: page.getByText("DM", { exact: true }) })
    .first()
    .click();

  const menu = page.getByRole("button", { name: /^More options for / });
  const stop = page.getByRole("menuitem", { name: /^Stop replying to / });
  const repliesOff = seen(page, "Replies off", true);

  // Undo puts it straight back.
  await menu.click();
  await stop.click();
  await expect(seen(page, /You won't reply to .+ anymore/)).toBeVisible();
  await expect(repliesOff).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(repliesOff).toHaveCount(0);

  await menu.click();
  await stop.click();
  await expect(repliesOff).toBeVisible();
  const draftsBefore = (await query("drafts?select=id")).length;

  await receive(page, "Hello? Anyone there?");
  type Received = { status: string; status_reason: string | null };
  const newest = async () =>
    (
      await query<Received>(
        "events?select=status,status_reason&order=received_at.desc&limit=1",
      )
    )[0];
  await expect.poll(async () => (await newest())?.status).toBe("ignored");
  expect((await newest())?.status_reason).toBe(
    "You stopped replying to this account.",
  );
  expect(await query("drafts?select=id")).toHaveLength(draftsBefore);

  await page.goto("/dashboard/conversations");
  await page
    .locator("main:visible li a")
    .filter({ has: page.getByText("DM", { exact: true }) })
    .first()
    .click();
  await expect(seen(page, "Hello? Anyone there?")).toBeVisible();
  await expect(
    seen(page, "Not replied: you stopped replying to this account."),
  ).toBeVisible();

  // Settings lists them, and turns replies back on.
  await page.goto("/dashboard/settings");
  await expect(seen(page, "Accounts you don't reply to")).toBeVisible();
  await page
    .getByRole("button", { name: /^Turn replies back on for / })
    .click();
  await expect(seen(page, /None yet\. To stop replying/)).toBeVisible();
  expect(await query("stopped_senders?select=id")).toHaveLength(0);
});

test("says old messages leave the app, not Instagram", async ({ page }) => {
  await logIn(page, ADMIN);
  for (const path of ["/dashboard/inbox", "/dashboard/conversations"]) {
    await page.goto(path);
    await expect(
      seen(page, "Messages are removed from this app after 30 days."),
    ).toBeVisible();
    await expect(
      seen(page, "Nothing is deleted from your Instagram."),
    ).toBeVisible();
  }
});

test("new accounts wait for the admin, who can approve and stop them", async ({
  page,
  browser,
}) => {
  const client = await (await browser.newContext()).newPage();
  await logIn(client, "ravi@example.test");
  await expect(
    seen(client, "Your account is waiting for approval."),
  ).toBeVisible();

  await logIn(page, ADMIN);
  await page.goto("/dashboard/admin/clients");
  const row = page
    .locator("main:visible li")
    .filter({ hasText: "ravi@example.test" });
  await expect(row.getByText("Waiting for approval")).toBeVisible();
  await row.getByRole("button", { name: "Approve" }).click();
  await expect(row.getByRole("button", { name: "Stop access" })).toBeVisible();

  await client.reload();
  await expect(
    seen(client, "Your account is waiting for approval."),
  ).toHaveCount(0);

  await row.getByRole("button", { name: "Stop access" }).click();
  await page.getByRole("button", { name: "Stop access" }).last().click();
  await expect(row.getByText("Access stopped")).toBeVisible();
  await client.reload();
  await expect(
    seen(client, "Replies are paused for your account."),
  ).toBeVisible();
  await client.close();
});
