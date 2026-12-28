import type { AddressInfo } from "node:net";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { Database } from "@/db/types";
import { draftsAnsweredInInstagram } from "@/server/drafting/answered";
import { ingestEvents } from "@/server/instagram/store";
import type { IncomingEvent } from "@/server/instagram/webhook-parser";

import { SECRET_KEY } from "../../e2e/settings";
import { startSupabase } from "../../e2e/stand-ins/supabase";

let stop: () => Promise<void>;
let rows: <T>(sql: string, params?: unknown[]) => Promise<T[]>;
let client: SupabaseClient<Database>;
let userId: string;
let accountId: string;
const ACCOUNT_IG = "shop_ig";

beforeAll(async () => {
  const { db, addUser, server } = await startSupabase(0);
  rows = db.rows;
  const { port } = server.address() as AddressInfo;
  client = createClient<Database>(`http://127.0.0.1:${port}`, SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  ({ id: userId } = await addUser("shop@example.test", "password"));
  accountId = await db.addAccount(userId);
  await rows("update public.ig_accounts set ig_user_id = $1 where id = $2", [
    ACCOUNT_IG,
    accountId,
  ]);
  stop = async () => {
    server.closeAllConnections();
    server.close();
    await db.close();
  };
}, 60_000);
afterAll(() => stop());

const comment = (
  id: string,
  from: string,
  username: string,
  parent?: string,
): IncomingEvent => ({
  channel: "comment",
  accountIgId: ACCOUNT_IG,
  eventId: id,
  senderId: from,
  senderUsername: username,
  text: "hi",
  threadId: parent ?? id,
  mediaId: "reel",
  mediaProductType: "REELS",
  parentCommentId: parent ?? null,
  receivedAt: new Date(),
  raw: {},
});

const thread = async () =>
  (
    await rows<{ participant_ig_id: string; participant_username: string }>(
      "select participant_ig_id, participant_username from public.conversations where external_id = 'c1'",
    )
  )[0];

describe("comment threads", () => {
  it("stay with whoever wrote the comment when someone else replies", async () => {
    await ingestEvents(client, [comment("c1", "priya", "priya.k")]);
    await ingestEvents(client, [comment("c2", "friend", "her.friend", "c1")]);
    expect(await thread()).toEqual({
      participant_ig_id: "priya",
      participant_username: "priya.k",
    });
    const [{ count }] = await rows<{ count: number }>(
      "select count(*)::int as count from public.conversations",
    );
    expect(count).toBe(1);
  });

  it("follow the customer's own new username", async () => {
    await ingestEvents(client, [comment("c3", "priya", "priya.new", "c1")]);
    expect((await thread())?.participant_username).toBe("priya.new");
  });
});

describe("draftsAnsweredInInstagram", () => {
  let pendingDraft: string;

  beforeAll(async () => {
    const [event] = await rows<{ id: string; conversation_id: string }>(
      "select id, conversation_id from public.events where ig_event_id = 'c3'",
    );
    const [draft] = await rows<{ id: string }>(
      `insert into public.drafts (user_id, ig_account_id, event_id, reply_type, text)
       values ($1, $2, $3, 'comment_reply', 'Thanks!') returning id`,
      [userId, accountId, event!.id],
    );
    pendingDraft = draft!.id;
  });

  const ownerReply = (id: string, secondsFromNow: number) =>
    rows(
      `insert into public.owner_replies (user_id, ig_account_id, channel, thread_id, ig_message_id, text, sent_at)
       values ($1, $2, 'comment', 'c1', $3, 'Hello!', now() + make_interval(secs => $4))`,
      [userId, accountId, id, secondsFromNow],
    );

  it("ignores replies from before the message", async () => {
    await ownerReply("before", -3600);
    expect(await draftsAnsweredInInstagram(client, [pendingDraft])).toEqual(
      new Set(),
    );
  });

  it("ignores replies this app sent", async () => {
    await rows(
      `insert into public.drafts (user_id, ig_account_id, event_id, reply_type, text, status, ig_message_id)
       select user_id, ig_account_id, event_id, reply_type, 'Sent by the app', 'sent', 'app-sent'
       from public.drafts where id = $1`,
      [pendingDraft],
    );
    await ownerReply("app-sent", 60);
    expect(await draftsAnsweredInInstagram(client, [pendingDraft])).toEqual(
      new Set(),
    );
  });

  it("spots a reply the owner typed in Instagram after the message", async () => {
    await ownerReply("typed", 120);
    expect(await draftsAnsweredInInstagram(client, [pendingDraft])).toEqual(
      new Set([pendingDraft]),
    );
  });
});
