import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/db/types";

import { isMissingTable } from "../stopped-senders";

type Db = SupabaseClient<Database>;

export async function draftsAnsweredInInstagram(
  db: Db,
  draftIds: string[],
): Promise<Set<string>> {
  const answered = new Set<string>();
  if (draftIds.length === 0) return answered;

  const fail = (what: string, error: { message: string }): never => {
    throw new Error(`${what}: ${error.message}`);
  };

  const { data: drafts, error } = await db
    .from("drafts")
    .select("id, event_id")
    .in("id", draftIds);
  if (error) fail("Loading drafts", error);
  const { data: events, error: eventsError } = await db
    .from("events")
    .select("id, ig_account_id, channel, received_at, conversation_id")
    .in(
      "id",
      drafts!.map((d) => d.event_id),
    );
  if (eventsError) fail("Loading messages", eventsError);
  const conversationIds = [
    ...new Set(events!.flatMap((e) => e.conversation_id ?? [])),
  ];
  if (conversationIds.length === 0) return answered;
  const { data: conversations, error: conversationsError } = await db
    .from("conversations")
    .select("id, external_id")
    .in("id", conversationIds);
  if (conversationsError) fail("Loading conversations", conversationsError);
  const threadOf = new Map(conversations!.map((c) => [c.id, c.external_id]));

  const earliest = events!
    .map((e) => e.received_at)
    .sort()
    .at(0)!;
  const { data: replies, error: repliesError } = await db
    .from("owner_replies")
    .select("ig_account_id, channel, thread_id, ig_message_id, sent_at")
    .in("thread_id", [...threadOf.values()])
    .gt("sent_at", earliest)
    .limit(500);
  // Before the migration runs there are no owner replies.
  if (repliesError && isMissingTable(repliesError)) return answered;
  if (repliesError) fail("Loading your own replies", repliesError);
  if (replies!.length === 0) return answered;

  const { data: sentByApp, error: sentError } = await db
    .from("drafts")
    .select("ig_message_id")
    .in(
      "ig_message_id",
      replies!.map((r) => r.ig_message_id),
    );
  if (sentError) fail("Loading sent replies", sentError);
  const fromApp = new Set(sentByApp!.map((d) => d.ig_message_id));
  const typedInInstagram = replies!.filter(
    (r) => !fromApp.has(r.ig_message_id),
  );

  const eventById = new Map(events!.map((e) => [e.id, e]));
  for (const draft of drafts!) {
    const event = eventById.get(draft.event_id);
    const thread = event?.conversation_id
      ? threadOf.get(event.conversation_id)
      : undefined;
    if (!event || !thread) continue;
    const after = Date.parse(event.received_at);
    if (
      typedInInstagram.some(
        (r) =>
          r.ig_account_id === event.ig_account_id &&
          r.channel === event.channel &&
          r.thread_id === thread &&
          Date.parse(r.sent_at) > after,
      )
    ) {
      answered.add(draft.id);
    }
  }
  return answered;
}
