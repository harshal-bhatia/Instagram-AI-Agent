import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createDatabase, type TestDatabase } from "./setup";

let db: TestDatabase;
let user: string;
let account: string;

const daysAgo = (days: number) =>
  new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

async function addConversation(external: string, lastAt: string) {
  const [row] = await db.rows<{ id: string }>(
    `insert into public.conversations (user_id, ig_account_id, channel, external_id, participant_ig_id, participant_username, last_message_at)
     values ($1, $2, 'dm', $3, 'priya', 'priya.k', $4) returning id`,
    [user, account, external, lastAt],
  );
  return row!.id;
}

async function addMessage(conversation: string, id: string, at: string) {
  const [event] = await db.rows<{ id: string }>(
    `insert into public.events (user_id, ig_account_id, conversation_id, channel, ig_event_id, sender_ig_id, sender_username, text, raw, received_at, status)
     values ($1, $2, $3, 'dm', $4, 'priya', 'priya.k', 'My address is 12 MG Road', '{"text": "My address is 12 MG Road"}', $5, 'drafted')
     returning id`,
    [user, account, conversation, id, at],
  );
  await db.rows(
    `insert into public.drafts (user_id, ig_account_id, event_id, reply_type, text, edited_text, ai_reason, status, decided_via, sent_at, intent)
     values ($1, $2, $3, 'dm', 'Thanks Priya!', 'Thanks Priya, on its way!', 'Order update', 'sent', 'dashboard', $4, 'order_status')`,
    [user, account, event!.id, at],
  );
  return event!.id;
}

const clear = () =>
  db.asServer<{ result: Record<string, number> }>(
    "select public.clear_old_messages(30) as result",
  );

let oldThread: string;
let liveThread: string;
let oldMessage: string;
let olderInLiveThread: string;
let recentMessage: string;

beforeAll(async () => {
  db = await createDatabase();
  user = await db.addUser("shop@example.test");
  account = await db.addAccount(user);

  oldThread = await addConversation("old", daysAgo(40));
  oldMessage = await addMessage(oldThread, "m1", daysAgo(40));
  liveThread = await addConversation("live", daysAgo(2));
  olderInLiveThread = await addMessage(liveThread, "m2", daysAgo(35));
  recentMessage = await addMessage(liveThread, "m3", daysAgo(2));

  for (const [id, at] of [
    ["r-old", daysAgo(40)],
    ["r-new", daysAgo(2)],
  ]) {
    await db.rows(
      `insert into public.owner_replies (user_id, ig_account_id, channel, thread_id, ig_message_id, text, sent_at)
       values ($1, $2, 'dm', 'live', $3, 'See you!', $4)`,
      [user, account, id, at],
    );
  }
  for (const [id, at] of [
    ["p-old", daysAgo(40)],
    ["p-new", daysAgo(2)],
  ]) {
    await db.rows(
      `insert into public.posts (user_id, ig_account_id, media_id, caption, fetched_at)
       values ($1, $2, $3, 'Blue mug', $4)`,
      [user, account, id, at],
    );
  }
}, 60_000);
afterAll(() => db.close());

describe("clear_old_messages", () => {
  it("erases what old messages said and who sent them", async () => {
    const [{ result }] = (await clear()) as [
      { result: Record<string, number> },
    ];
    expect(result).toEqual({
      messages: 2,
      replies: 2,
      ownerReplies: 1,
      conversations: 1,
      posts: 1,
    });

    const events = await db.rows<Record<string, unknown>>(
      "select id, text, raw, sender_username, sender_ig_id, conversation_id, cleared_at from public.events where id = any($1)",
      [[oldMessage, olderInLiveThread]],
    );
    for (const event of events) {
      expect(event).toMatchObject({
        text: null,
        raw: {},
        sender_username: null,
        conversation_id: null,
      });
      expect(event.sender_ig_id).toMatch(/^h:[0-9a-f]{32}$/);
      expect(event.cleared_at).not.toBeNull();
    }

    const drafts = await db.rows<Record<string, unknown>>(
      "select text, edited_text, ai_reason, status, intent from public.drafts where event_id = any($1)",
      [[oldMessage, olderInLiveThread]],
    );
    for (const draft of drafts) {
      // Still counted as sent, and as edited, without the words.
      expect(draft).toEqual({
        text: "",
        edited_text: "",
        ai_reason: null,
        status: "sent",
        intent: "order_status",
      });
    }
  });

  it("keeps recent messages, and conversations that are still going", async () => {
    const [recent] = await db.rows<{ text: string; cleared_at: string | null }>(
      "select text, cleared_at from public.events where id = $1",
      [recentMessage],
    );
    expect(recent).toEqual({
      text: "My address is 12 MG Road",
      cleared_at: null,
    });
    expect(
      await db.rows("select external_id from public.conversations order by 1"),
    ).toEqual([{ external_id: "live" }]);
    expect(
      await db.rows("select ig_message_id from public.owner_replies"),
    ).toEqual([{ ig_message_id: "r-new" }]);
    expect(await db.rows("select media_id from public.posts")).toEqual([
      { media_id: "p-new" },
    ]);
  });

  it("leaves Insights' numbers as they were", async () => {
    const [{ o }] = (await db.asUser(user)(
      "select public.account_insights($1, 90) as o",
      [user],
    )) as [{ o: Record<string, unknown> }];
    expect(o).toMatchObject({
      messages: 3,
      // The same customer before and after clearing.
      customers: 1,
      outcomes: { edited: 3 },
    });
  });

  it("does nothing the second time", async () => {
    const [{ result }] = (await clear()) as [
      { result: Record<string, number> },
    ];
    expect(Object.values(result).every((n) => n === 0)).toBe(true);
  });

  it("can only be run by the server", async () => {
    await expect(
      db.asUser(user)("select public.clear_old_messages(30)"),
    ).rejects.toThrow(/permission denied/);
    await expect(
      db.asVisitor("select public.clear_old_messages(30)"),
    ).rejects.toThrow(/permission denied/);
  });
});
