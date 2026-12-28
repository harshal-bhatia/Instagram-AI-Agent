import "server-only";

import type { Channel } from "@/db/types";
import { getCurrentUser } from "@/lib/auth/dal";
import { retentionCutoff } from "@/lib/retention";
import { searchPattern } from "@/lib/search";
import { createClient } from "@/lib/supabase/server";
import { draftsAnsweredInInstagram } from "@/server/drafting/answered";
import { findStoppedSender, isMissingTable } from "@/server/stopped-senders";

export type ConversationFilters = { q: string; channel: Channel | null };

type SearchParams = Record<string, string | string[] | undefined>;

export function parseConversationFilters(
  params: SearchParams,
): ConversationFilters {
  const first = (v: string | string[] | undefined) =>
    (Array.isArray(v) ? v[0] : v) ?? "";
  const channel = first(params.channel);
  return {
    q: first(params.q).trim().slice(0, 100),
    channel: channel === "dm" || channel === "comment" ? channel : null,
  };
}

const CONVERSATION_COLUMNS =
  "id, ig_account_id, channel, external_id, participant_username, participant_ig_id, media_id, last_message_at, reply_window_ends_at";

export async function getConversations(filters: ConversationFilters) {
  const user = await getCurrentUser();
  const supabase = await createClient();

  let query = supabase
    .from("conversations")
    .select(CONVERSATION_COLUMNS)
    .eq("user_id", user.id)
    .gte("last_message_at", retentionCutoff())
    .order("last_message_at", { ascending: false, nullsFirst: false })
    .limit(50);
  if (filters.channel) query = query.eq("channel", filters.channel);
  const pattern = searchPattern(filters.q);
  if (pattern) query = query.ilike("participant_username", pattern);

  const { data: conversations, error } = await query;
  if (error) throw new Error(`Loading conversations: ${error.message}`);
  if (conversations.length === 0) return [];

  const ids = conversations.map((c) => c.id);
  const { data: events, error: eventsError } = await supabase
    .from("events")
    .select("id, conversation_id, text, received_at, status")
    .in("conversation_id", ids)
    .order("received_at", { ascending: false })
    .limit(500);
  if (eventsError) {
    throw new Error(`Loading messages: ${eventsError.message}`);
  }

  const { data: pending, error: pendingError } = await supabase
    .from("drafts")
    .select("event_id")
    .eq("user_id", user.id)
    .eq("status", "pending")
    .in(
      "event_id",
      events.map((e) => e.id),
    );
  if (pendingError) {
    throw new Error(`Loading drafts: ${pendingError.message}`);
  }

  const conversationOf = new Map(events.map((e) => [e.id, e.conversation_id]));
  const pendingCount = new Map<string, number>();
  for (const draft of pending) {
    const id = conversationOf.get(draft.event_id);
    if (id) pendingCount.set(id, (pendingCount.get(id) ?? 0) + 1);
  }
  const lastEvent = new Map<string, (typeof events)[number]>();
  for (const event of events) {
    if (event.conversation_id && !lastEvent.has(event.conversation_id)) {
      lastEvent.set(event.conversation_id, event);
    }
  }

  return conversations.map((conversation) => {
    const last = lastEvent.get(conversation.id);
    return {
      ...conversation,
      lastText: last?.text ?? null,
      waitingForYou: pendingCount.get(conversation.id) ?? 0,
      drafting: last?.status === "received" || last?.status === "processing",
    };
  });
}

export type ConversationSummary = Awaited<
  ReturnType<typeof getConversations>
>[number];

export async function getConversation(id: string) {
  const user = await getCurrentUser();
  const supabase = await createClient();

  const { data: conversation, error } = await supabase
    .from("conversations")
    .select(CONVERSATION_COLUMNS)
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (error) throw new Error(`Loading the conversation: ${error.message}`);
  if (!conversation) return null;

  const [{ data: events, error: eventsError }, stopped] = await Promise.all([
    supabase
      .from("events")
      .select(
        "id, conversation_id, channel, sender_username, sender_ig_id, text, received_at, status, status_reason",
      )
      .eq("conversation_id", id)
      .gte("received_at", retentionCutoff())
      .order("received_at", { ascending: true })
      .limit(200),
    findStoppedSender(supabase, {
      igAccountId: conversation.ig_account_id,
      senderIgId: conversation.participant_ig_id,
      username: conversation.participant_username,
    }),
  ]);
  if (eventsError) {
    throw new Error(`Loading messages: ${eventsError.message}`);
  }

  const { data: drafts, error: draftsError } = events.length
    ? await supabase
        .from("drafts")
        .select(
          "id, event_id, reply_type, text, edited_text, intent, confidence, needs_human, ai_reason, status, expires_at, decided_via, sent_at, error, created_at, model, prompt_version, language, knowledge",
        )
        .in(
          "event_id",
          events.map((e) => e.id),
        )
        .order("created_at", { ascending: true })
    : { data: [], error: null };
  if (draftsError) throw new Error(`Loading drafts: ${draftsError.message}`);

  // Ordered oldest first, so the newest draft for each message wins.
  const draftByEvent = new Map((drafts ?? []).map((d) => [d.event_id, d]));
  const [ownerReplies, answered] = await Promise.all([
    loadOwnerReplies(
      supabase,
      conversation,
      new Set((drafts ?? []).map((d) => d.id)),
    ),
    draftsAnsweredInInstagram(
      supabase,
      [...draftByEvent.values()]
        .filter((d) => d.status === "pending")
        .map((d) => d.id),
    ),
  ]);
  return {
    conversation,
    stopped: stopped !== null,
    ownerReplies,
    messages: events.map((event) => {
      const draft = draftByEvent.get(event.id) ?? null;
      return {
        ...event,
        draft,
        answeredInInstagram: draft ? answered.has(draft.id) : false,
      };
    }),
  };
}

async function loadOwnerReplies(
  supabase: Awaited<ReturnType<typeof createClient>>,
  conversation: {
    ig_account_id: string;
    channel: Channel;
    external_id: string;
  },
  shownDraftIds: Set<string>,
) {
  const { data: replies, error } = await supabase
    .from("owner_replies")
    .select("id, text, sent_at, ig_message_id")
    .eq("ig_account_id", conversation.ig_account_id)
    .eq("channel", conversation.channel)
    .eq("thread_id", conversation.external_id)
    .gte("sent_at", retentionCutoff())
    .order("sent_at", { ascending: true })
    .limit(200);
  // Before the migration runs there are none.
  if (error && isMissingTable(error)) return [];
  if (error) throw new Error(`Loading your own replies: ${error.message}`);
  if (replies.length === 0) return [];

  const { data: sentByApp, error: draftsError } = await supabase
    .from("drafts")
    .select("id, ig_message_id")
    .in(
      "ig_message_id",
      replies.map((r) => r.ig_message_id),
    );
  if (draftsError) throw new Error(`Loading drafts: ${draftsError.message}`);
  const draftOf = new Map(sentByApp.map((d) => [d.ig_message_id, d.id]));

  return replies.flatMap((reply) => {
    const draftId = draftOf.get(reply.ig_message_id);
    if (draftId && shownDraftIds.has(draftId)) return [];
    return [
      {
        id: reply.id,
        text: reply.text,
        sent_at: reply.sent_at,
        via: draftId ? ("app" as const) : ("instagram" as const),
      },
    ];
  });
}

export type OwnerReplyItem = NonNullable<
  Awaited<ReturnType<typeof getConversation>>
>["ownerReplies"][number];

export type ThreadMessage = NonNullable<
  Awaited<ReturnType<typeof getConversation>>
>["messages"][number];
