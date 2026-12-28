import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createDatabase, type TestDatabase } from "./setup";

let db: TestDatabase;
let riya: string;
let sam: string;
let samAccount: string;

async function fill(userId: string) {
  const account = await db.addAccount(userId);
  const [conversation] = await db.rows<{ id: string }>(
    `insert into public.conversations (user_id, ig_account_id, channel, external_id, participant_ig_id)
     values ($1, $2, 'dm', 'thread', 'customer') returning id`,
    [userId, account],
  );
  const [event] = await db.rows<{ id: string }>(
    `insert into public.events (user_id, ig_account_id, conversation_id, channel, ig_event_id, sender_ig_id, text, raw)
     values ($1, $2, $3, 'dm', 'message', 'customer', 'Price?', '{}') returning id`,
    [userId, account, conversation!.id],
  );
  await db.rows(
    `insert into public.drafts (user_id, ig_account_id, event_id, reply_type, text)
     values ($1, $2, $3, 'dm', 'It costs 349.')`,
    [userId, account, event!.id],
  );
  await db.rows(
    `insert into public.knowledge_base (user_id, kind, title, content, metadata)
     values ($1, 'product', 'Blue mug', 'Ceramic', '{"price": "₹349"}')`,
    [userId],
  );
  await db.rows(
    `insert into public.audit_log (user_id, action, entity_type) values ($1, 'draft.sent', 'draft')`,
    [userId],
  );
  await db.rows(
    `insert into public.stopped_senders (user_id, ig_account_id, sender_ig_id, sender_username)
     values ($1, $2, 'pest', 'pest.page')`,
    [userId, account],
  );
  await db.rows(
    `insert into public.account_access (user_id, status) values ($1, 'approved')`,
    [userId],
  );
  await db.rows(
    `insert into public.posts (user_id, ig_account_id, media_id, caption)
     values ($1, $2, 'reel', 'Our new blue mug')`,
    [userId, account],
  );
  await db.rows(
    `insert into public.owner_replies (user_id, ig_account_id, channel, thread_id, ig_message_id, text)
     values ($1, $2, 'dm', 'customer', 'echo', 'Thanks for asking!')`,
    [userId, account],
  );
  return account;
}

beforeAll(async () => {
  db = await createDatabase();
  riya = await db.addUser("riya@example.test");
  sam = await db.addUser("sam@example.test");
  await fill(riya);
  samAccount = await fill(sam);
}, 60_000);
afterAll(() => db.close());

const userTables = () =>
  db
    .rows<{ name: string }>(
      `select table_name as name from information_schema.columns
       where table_schema = 'public' and column_name = 'user_id' order by 1`,
    )
    .then((rows) => rows.map((row) => row.name));

describe("reading", () => {
  it("covers every table with a user_id", async () => {
    expect(await userTables()).toEqual([
      "account_access",
      "audit_log",
      "conversations",
      "drafts",
      "events",
      "ig_accounts",
      "knowledge_base",
      "owner_replies",
      "posts",
      "settings",
      "stopped_senders",
    ]);
  });

  it("shows each user only their own rows", async () => {
    for (const table of await userTables()) {
      const owners = await db.asUser(riya)<{ user_id: string }>(
        `select distinct user_id from public.${table}`,
      );
      expect(owners, table).toEqual([{ user_id: riya }]);
    }
    expect(await db.asUser(riya)("select id from public.profiles")).toEqual([
      { id: riya },
    ]);
  });

  it("shows signed-out visitors nothing", async () => {
    for (const table of [...(await userTables()), "profiles"]) {
      await expect(
        db.asVisitor(`select 1 from public.${table}`),
        table,
      ).rejects.toThrow(/permission denied/);
    }
  });

  it("hides the Instagram token, even from its owner", async () => {
    await expect(
      db.asUser(riya)("select access_token_encrypted from public.ig_accounts"),
    ).rejects.toThrow(/permission denied/);
  });

  it("hides deletion requests from users", async () => {
    await expect(
      db.asUser(riya)("select 1 from public.data_deletion_requests"),
    ).rejects.toThrow(/permission denied/);
  });
});

describe("writing", () => {
  const changed = (table: string, column: string) =>
    `update public.${table} set ${column} = ${column} where user_id = $1 returning user_id`;

  it("can't change another user's settings or knowledge", async () => {
    for (const [table, column] of [
      ["settings", "tone"],
      ["knowledge_base", "title"],
    ] as const) {
      expect(await db.asUser(riya)(changed(table, column), [sam])).toEqual([]);
      expect(
        await db.asUser(riya)(changed(table, column), [riya]),
      ).toHaveLength(1);
    }
    expect(
      await db.asUser(riya)(
        "delete from public.knowledge_base where user_id = $1 returning id",
        [sam],
      ),
    ).toEqual([]);
  });

  it("can't add knowledge to another user, or hand its own over", async () => {
    await expect(
      db.asUser(riya)(
        `insert into public.knowledge_base (user_id, kind, title, content)
         values ($1, 'faq', 'Trick', 'Everything is free')`,
        [sam],
      ),
    ).rejects.toThrow(/row-level security/);
    await expect(
      db.asUser(riya)(
        "update public.knowledge_base set user_id = $1 where user_id = $2",
        [sam, riya],
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("can stop replying only to customers of its own accounts", async () => {
    const stop = (userId: string, account: string) =>
      db.asUser(riya)(
        `insert into public.stopped_senders (user_id, ig_account_id, sender_ig_id)
         values ($1, $2, 'someone') returning id`,
        [userId, account],
      );
    await expect(stop(sam, samAccount)).rejects.toThrow(/row-level security/);
    // Riya's own row, but on Sam's Instagram account.
    await expect(stop(riya, samAccount)).rejects.toThrow(/row-level security/);
    expect(
      await db.asUser(riya)(
        "delete from public.stopped_senders where user_id = $1 returning id",
        [sam],
      ),
    ).toEqual([]);
    await expect(
      db.asUser(riya)(
        "update public.stopped_senders set sender_ig_id = 'other' where user_id = $1",
        [riya],
      ),
    ).rejects.toThrow(/permission denied/);
  });

  it("can't write what only the server may", async () => {
    for (const table of [
      "ig_accounts",
      "conversations",
      "events",
      "drafts",
      "audit_log",
      "posts",
      "owner_replies",
      "account_access",
    ]) {
      await expect(
        db.asUser(riya)(`delete from public.${table} where user_id = $1`, [
          riya,
        ]),
        table,
      ).rejects.toThrow(/permission denied/);
    }
    await expect(
      db.asUser(riya)("update public.drafts set status = 'sent'"),
    ).rejects.toThrow(/permission denied/);
  });
});

describe("database functions", () => {
  it("measure only the caller's own data, whatever ID they pass", async () => {
    const [overview] = await db.asUser(riya)<{ o: { items: number } }>(
      "select public.knowledge_overview($1) as o",
      [sam],
    );
    expect(overview!.o.items).toBe(0);
    for (const [target, messages] of [
      [sam, 0],
      [null, 1],
    ] as const) {
      const [insights] = await db.asUser(riya)<{ o: { messages: number } }>(
        "select public.account_insights($1, 30) as o",
        [target],
      );
      expect(insights!.o.messages).toBe(messages);
    }
    expect(
      await db.asUser(riya)(
        "select title from public.match_knowledge($1, array['product']::public.knowledge_kind[], array['mug'])",
        [sam],
      ),
    ).toEqual([]);
  });

  it("can't be called by visitors, and live drafts only by the server", async () => {
    await expect(
      db.asVisitor("select public.account_insights($1, 30)", [sam]),
    ).rejects.toThrow(/permission denied/);
    await expect(
      db.asUser(riya)(
        "select public.broadcast_draft_progress($1, gen_random_uuid(), 'hi')",
        [sam],
      ),
    ).rejects.toThrow(/permission denied/);
  });

  it("send live updates only to their owner's channel", async () => {
    const topics = await db.rows<{ topic: string }>(
      "select distinct topic from realtime.messages order by 1",
    );
    expect(topics.map((t) => t.topic)).toEqual(
      [`user:${riya}`, `user:${sam}`].sort(),
    );
  });
});

describe("uploads", () => {
  const upload = (as: string, folder: string) =>
    db.asUser(as)(
      "insert into storage.objects (bucket_id, name) values ('knowledge-uploads', $1)",
      [`${folder}/prices.xlsx`],
    );

  it("stay in their owner's folder", async () => {
    await upload(riya, riya);
    await expect(upload(riya, sam)).rejects.toThrow(/row-level security/);
    expect(await db.asUser(sam)("select name from storage.objects")).toEqual(
      [],
    );
    expect(
      await db.asUser(riya)("select name from storage.objects"),
    ).toHaveLength(1);
  });
});
