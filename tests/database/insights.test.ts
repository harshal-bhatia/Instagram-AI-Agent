import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { parseInsights } from "@/server/insights/report";

import { createDatabase, type TestDatabase } from "./setup";

let db: TestDatabase;
let shop: string;
let account: string;
let other: string;

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

let n = 0;
async function message(
  m: {
    user?: string;
    account?: string;
    at: string;
    channel?: "dm" | "comment";
    from?: string;
    status?: string;
  },
  ...drafts: Record<string, unknown>[]
) {
  const owner = m.user ?? shop;
  const ig = m.account ?? account;
  const [event] = await db.rows<{ id: string }>(
    `insert into public.events (user_id, ig_account_id, channel, ig_event_id, sender_ig_id, text, raw, status, received_at)
     values ($1, $2, $3, $4, $5, 'Hi', '{}', $6, $7) returning id`,
    [
      owner,
      ig,
      m.channel ?? "dm",
      `m${++n}`,
      m.from ?? "a",
      m.status ?? "drafted",
      m.at,
    ],
  );
  for (const draft of drafts) {
    const row = {
      user_id: owner,
      ig_account_id: ig,
      event_id: event!.id,
      reply_type: "dm",
      text: "Hello",
      intent: "price_question",
      created_at: m.at,
      ...draft,
    };
    const columns = Object.keys(row);
    await db.rows(
      `insert into public.drafts (${columns.join(", ")})
       values (${columns.map((_, i) => `$${i + 1}`).join(", ")})`,
      Object.values(row),
    );
  }
}

const insights = async (
  user: string | null,
  days: number,
  timeZone = "UTC",
) => {
  const [row] = await db.asServer<{ data: unknown }>(
    "select public.account_insights($1, $2, $3) as data",
    [user, days, timeZone],
  );
  return parseInsights(row!.data);
};

beforeAll(async () => {
  db = await createDatabase();
  shop = await db.addUser("shop@example.test");
  other = await db.addUser("other@example.test");
  account = await db.addAccount(shop);
  const otherAccount = await db.addAccount(other);
  const testAccount = await db.addAccount(other, { test: true });

  const at = ago(MINUTE * 90);
  const after = (ms: number) =>
    new Date(new Date(at).getTime() + ms).toISOString();
  const sent = { status: "sent", decided_via: "dashboard" };
  await message({ at }, { ...sent, sent_at: after(10 * MINUTE) });
  await message(
    { at, channel: "comment", from: "b" },
    { ...sent, edited_text: "Hello!", sent_at: after(80 * MINUTE) },
  );
  await message(
    { at },
    { status: "sent", decided_via: "auto", sent_at: after(MINUTE) },
  );
  // Written twice: only the newest draft counts.
  await message(
    { at },
    { status: "failed", created_at: ago(80 * MINUTE) },
    { status: "pending", intent: "complaint", created_at: ago(70 * MINUTE) },
  );
  await message({ at }, { status: "rejected" });
  await message({ at, status: "ignored" });
  await message({ at, status: "failed" });
  // The week before.
  await message({ at: ago(9 * DAY) }, { status: "expired" });

  await message({ user: other, account: otherAccount, at });
  await message({ user: other, account: testAccount, at });
}, 60_000);
afterAll(() => db.close());

describe("account_insights", () => {
  it("counts each message once, under what happened to it", async () => {
    const data = await insights(shop, 7);
    expect(data.messages).toBe(7);
    expect(data.previousMessages).toBe(1);
    expect(data.customers).toBe(2);
    expect(data.outcomes).toEqual({
      asWritten: 1,
      edited: 1,
      automatic: 1,
      waiting: 1,
      rejected: 1,
      ignored: 1,
      failed: 1,
      expired: 0,
    });
  });

  it("groups replies by what was asked", async () => {
    const data = await insights(shop, 7);
    expect(data.intents).toEqual([
      {
        intent: "price_question",
        total: 4,
        asWritten: 1,
        edited: 1,
        rejected: 1,
      },
      { intent: "complaint", total: 1, asWritten: 0, edited: 0, rejected: 0 },
    ]);
  });

  it("measures reply times from the customer's message", async () => {
    const data = await insights(shop, 7);
    expect(data.medianReplySeconds).toBeCloseTo(600, 0);
    expect(data.withinHour).toBe(2);
  });

  it("returns every day and hour, with zeros", async () => {
    const data = await insights(shop, 30);
    expect(data.days).toHaveLength(30);
    expect(data.hours).toHaveLength(24);
    const sum = data.days.reduce((all, d) => all + d.dms + d.comments, 0);
    expect(sum).toBe(data.messages);
    expect(data.hours.reduce((a, b) => a + b)).toBe(data.messages);
    expect(data.messages).toBe(8);
  });

  it("starts days at midnight in the owner's time zone", async () => {
    const traveller = await db.addUser("tz@example.test");
    const ig = await db.addAccount(traveller);
    // 20:30 UTC is already the next day, 02:00, in India.
    const yesterday = ago(DAY).slice(0, 10);
    await message({
      user: traveller,
      account: ig,
      at: `${yesterday}T20:30:00Z`,
    });
    const utc = await insights(traveller, 3, "UTC");
    const india = await insights(traveller, 3, "Asia/Kolkata");
    const dayOf = (data: typeof utc) => data.days.find((d) => d.dms > 0)?.day;
    expect(dayOf(utc)).toBe(yesterday);
    expect(dayOf(india)).toBe(ago(0).slice(0, 10));
    expect(utc.hours[20]).toBe(1);
    expect(india.hours[2]).toBe(1);
  });

  it("covers every client for the admin, without test accounts", async () => {
    const before = (await insights(other, 7)).messages;
    expect(before).toBe(2);
    const everyone = await insights(null, 7);
    // shop 7, other 1 (their test message left out), traveller 1.
    expect(everyone.messages).toBe(9);
  });

  it("gives a new account zeros, not an error", async () => {
    const id = await db.addUser("new@example.test");
    const data = await insights(id, 7);
    expect(data.messages).toBe(0);
    expect(data.medianReplySeconds).toBeNull();
    expect(data.intents).toEqual([]);
    expect(data.days).toHaveLength(7);
  });
});
