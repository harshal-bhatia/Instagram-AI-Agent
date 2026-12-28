import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database, EventStatus, Json, ReplyType } from "@/db/types";

import type { DraftContext, HistoryMessage } from "../ai/prompt";
import type { ApprovalSettings } from "../approval/rules";
import { type Access, getAccess } from "../access";
import { findStoppedSender, isMissingTable } from "../stopped-senders";
import { mergeHistory } from "./history";

type Db = SupabaseClient<Database>;

const HISTORY_LIMIT = 10;

function fail(what: string, error: { message: string }): never {
  throw new Error(`${what}: ${error.message}`);
}

export type DraftJob = {
  eventId: string;
  userId: string;
  igAccountId: string;
  channel: "dm" | "comment";
  text: string | null;
  replyWindowEndsAt: string | null;
  alreadyDrafted: boolean;
  accountActive: boolean;
  senderStopped: boolean;
  isTestAccount: boolean;
  access: Access;
  post: {
    mediaId: string;
    caption: string | null;
    fetchedAt: string | null;
  } | null;
  context: Omit<DraftContext, "message"> & { message: string };
  approval: ApprovalSettings;
};

export async function loadDraftJob(
  db: Db,
  eventId: string,
): Promise<DraftJob | null> {
  const { data: event, error } = await db
    .from("events")
    .select(
      "id, user_id, ig_account_id, conversation_id, channel, text, sender_ig_id, sender_username, media_id, received_at",
    )
    .eq("id", eventId)
    .maybeSingle();
  if (error) fail("Loading the event", error);
  if (!event) return null;

  const userId = event.user_id;
  const [
    account,
    settings,
    profile,
    existingDraft,
    conversation,
    stopped,
    post,
    access,
  ] = await Promise.all([
    db
      .from("ig_accounts")
      .select("username, display_name, status, is_test")
      .eq("id", event.ig_account_id)
      .maybeSingle(),
    db
      .from("settings")
      .select(
        "tone, reply_language, blocked_words, require_approval_dms, require_approval_comments, auto_send_intents",
      )
      .eq("user_id", userId)
      .maybeSingle(),
    db
      .from("knowledge_base")
      .select("title, content")
      .eq("user_id", userId)
      .eq("kind", "brand_profile")
      .limit(1)
      .maybeSingle(),
    db.from("drafts").select("id").eq("event_id", eventId).limit(1),
    event.conversation_id
      ? db
          .from("conversations")
          .select("reply_window_ends_at, channel, external_id")
          .eq("id", event.conversation_id)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    findStoppedSender(db, {
      igAccountId: event.ig_account_id,
      senderIgId: event.sender_ig_id,
      username: event.sender_username,
    }),
    event.channel === "comment" && event.media_id
      ? loadPost(db, event.ig_account_id, event.media_id)
      : Promise.resolve(null),
    getAccess(db, userId),
  ]);
  for (const [what, result] of [
    ["Loading the account", account],
    ["Loading settings", settings],
    ["Loading the brand profile", profile],
    ["Checking for an existing draft", existingDraft],
    ["Loading the conversation", conversation],
  ] as const) {
    if (result.error) fail(what, result.error);
  }

  return {
    eventId,
    userId,
    igAccountId: event.ig_account_id,
    channel: event.channel,
    text: event.text,
    replyWindowEndsAt: conversation.data?.reply_window_ends_at ?? null,
    alreadyDrafted: (existingDraft.data ?? []).length > 0,
    accountActive: account.data?.status !== "disconnected",
    senderStopped: stopped !== null,
    isTestAccount: account.data?.is_test ?? false,
    access,
    post:
      event.channel === "comment" && event.media_id
        ? {
            mediaId: event.media_id,
            caption: post?.caption ?? null,
            fetchedAt: post?.fetched_at ?? null,
          }
        : null,
    // Without settings, every reply waits for approval.
    approval: {
      requireApprovalDms: settings.data?.require_approval_dms ?? true,
      requireApprovalComments: settings.data?.require_approval_comments ?? true,
      autoSendIntents: settings.data?.auto_send_intents ?? [],
    },
    context: {
      channel: event.channel,
      message: event.text ?? "",
      customerUsername: event.sender_username,
      brand: {
        name:
          profile.data?.title ||
          account.data?.display_name ||
          account.data?.username ||
          "our shop",
        about: profile.data?.content || null,
        tone: settings.data?.tone ?? "friendly",
        replyLanguage: settings.data?.reply_language ?? "match_customer",
      },
      knowledge: [],
      postCaption: post?.caption ?? null,
      history: event.conversation_id
        ? await loadHistory(db, {
            conversationId: event.conversation_id,
            igAccountId: event.ig_account_id,
            thread: conversation.data
              ? {
                  channel: conversation.data.channel,
                  externalId: conversation.data.external_id,
                }
              : null,
            currentEventId: eventId,
            before: event.received_at,
          })
        : [],
      blockedWords: settings.data?.blocked_words ?? [],
    },
  };
}

async function loadPost(db: Db, igAccountId: string, mediaId: string) {
  const { data, error } = await db
    .from("posts")
    .select("caption, fetched_at")
    .eq("ig_account_id", igAccountId)
    .eq("media_id", mediaId)
    .maybeSingle();
  if (error && isMissingTable(error)) return null;
  if (error) fail("Loading the post", error);
  return data;
}

async function loadHistory(
  db: Db,
  input: {
    conversationId: string;
    igAccountId: string;
    thread: { channel: "dm" | "comment"; externalId: string } | null;
    currentEventId: string;
    before: string;
  },
): Promise<HistoryMessage[]> {
  const { data: events, error } = await db
    .from("events")
    .select("id, text, received_at, sender_username")
    .eq("conversation_id", input.conversationId)
    .neq("id", input.currentEventId)
    .lte("received_at", input.before)
    .order("received_at", { ascending: false })
    .limit(HISTORY_LIMIT);
  if (error) fail("Loading the conversation history", error);

  const eventIds = (events ?? []).map((e) => e.id);
  const [sent, owner] = await Promise.all([
    eventIds.length
      ? db
          .from("drafts")
          .select("text, edited_text, sent_at, created_at, ig_message_id")
          .in("event_id", eventIds)
          .eq("status", "sent")
      : Promise.resolve({ data: [], error: null }),
    input.thread
      ? db
          .from("owner_replies")
          .select("text, sent_at, ig_message_id")
          .eq("ig_account_id", input.igAccountId)
          .eq("channel", input.thread.channel)
          .eq("thread_id", input.thread.externalId)
          .lte("sent_at", input.before)
          .order("sent_at", { ascending: false })
          .limit(HISTORY_LIMIT)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (sent.error) fail("Loading sent replies", sent.error);
  // Before the migration runs there are no owner replies to add.
  if (owner.error && !isMissingTable(owner.error)) {
    fail("Loading the shop's own replies", owner.error);
  }

  return mergeHistory({
    customerMessages: (events ?? []).map((e) => ({
      text: e.text,
      at: e.received_at,
      username: e.sender_username,
    })),
    sentReplies: (sent.data ?? []).map((d) => ({
      text: d.edited_text ?? d.text,
      at: d.sent_at ?? d.created_at,
      igMessageId: d.ig_message_id,
    })),
    ownerReplies: (owner.error ? [] : (owner.data ?? [])).map((r) => ({
      text: r.text,
      at: r.sent_at,
      igMessageId: r.ig_message_id,
    })),
  });
}

export async function setEventStatus(
  db: Db,
  eventId: string,
  status: EventStatus,
  reason: string | null = null,
): Promise<string | null> {
  const { data, error } = await db
    .from("events")
    .update({
      status,
      status_reason: reason,
      ...(status !== "processing" && {
        processed_at: new Date().toISOString(),
      }),
    })
    .eq("id", eventId)
    .select("user_id");
  if (error) fail("Updating the event status", error);
  return data[0]?.user_id ?? null;
}

export async function saveDraft(
  db: Db,
  input: {
    job: DraftJob;
    reply: string;
    intent: string;
    confidence: number;
    needsHuman: boolean;
    reason: string;
    language: string;
    model: string;
    promptVersion: string;
    knowledge: Json;
  },
) {
  const { job } = input;
  const replyType: ReplyType = job.channel === "dm" ? "dm" : "comment_reply";
  const { data, error } = await db
    .from("drafts")
    .insert({
      user_id: job.userId,
      ig_account_id: job.igAccountId,
      event_id: job.eventId,
      reply_type: replyType,
      text: input.reply,
      intent: input.intent,
      confidence: input.confidence,
      needs_human: input.needsHuman,
      ai_reason: input.reason,
      language: input.language,
      model: input.model,
      prompt_version: input.promptVersion,
      knowledge: input.knowledge,
      expires_at: job.replyWindowEndsAt,
    })
    .select("id")
    .single();
  if (error) fail("Saving the draft", error);
  await setEventStatus(db, job.eventId, "drafted");
  return data.id;
}

export async function findStuckEvents(
  db: Db,
  { olderThan, newerThan }: { olderThan: Date; newerThan: Date },
) {
  const { data, error } = await db
    .from("events")
    .select("id")
    .eq("status", "received")
    .lt("received_at", olderThan.toISOString())
    .gt("received_at", newerThan.toISOString())
    .limit(100);
  if (error) fail("Finding stuck events", error);
  return (data ?? []).map((e) => e.id);
}
