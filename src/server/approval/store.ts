import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database, DecisionSource, ReplyType } from "@/db/types";

import { logAudit } from "../instagram/store";
import { replyDeadline } from "./rules";

type Db = SupabaseClient<Database>;

function fail(what: string, error: { message: string }): never {
  throw new Error(`${what}: ${error.message}`);
}

export type Decision =
  | {
      kind: "approve";
      editedText: string | null;
      replyType?: ReplyType;
    }
  | { kind: "reject" };

export async function decideDraft(
  db: Db,
  input: {
    draftId: string;
    userId: string;
    actorId: string | null;
    via: DecisionSource;
    decision: Decision;
  },
): Promise<boolean> {
  const { decision } = input;
  const now = new Date().toISOString();
  const update =
    decision.kind === "reject"
      ? { status: "rejected" as const }
      : {
          status: decision.editedText
            ? ("edited" as const)
            : ("approved" as const),
          edited_text: decision.editedText,
          ...(decision.replyType && { reply_type: decision.replyType }),
          error: null,
        };

  const { data, error } = await db
    .from("drafts")
    .update({
      ...update,
      decided_by: input.actorId,
      decided_via: input.via,
      decided_at: now,
    })
    .eq("id", input.draftId)
    .eq("user_id", input.userId)
    .eq("status", "pending")
    .select("id, status");
  if (error) fail("Saving the decision", error);
  const [row] = data;
  if (!row) return false;

  await logAudit(db, {
    userId: input.userId,
    actorId: input.actorId,
    action:
      decision.kind === "reject"
        ? "draft.rejected"
        : input.via === "auto"
          ? "draft.auto_approved"
          : row.status === "edited"
            ? "draft.edited_and_approved"
            : "draft.approved",
    entityType: "draft",
    entityId: input.draftId,
    details:
      decision.kind === "approve" && decision.replyType
        ? { reply_type: decision.replyType }
        : {},
  });
  return true;
}

export async function retryFailedSend(
  db: Db,
  input: { draftId: string; userId: string; actorId: string },
): Promise<boolean> {
  const { data, error } = await db
    .from("drafts")
    .update({ status: "approved", error: null })
    .eq("id", input.draftId)
    .eq("user_id", input.userId)
    .eq("status", "failed")
    .select("id");
  if (error) fail("Retrying the send", error);
  if (data.length === 0) return false;
  await logAudit(db, {
    userId: input.userId,
    actorId: input.actorId,
    action: "reply.retried",
    entityType: "draft",
    entityId: input.draftId,
  });
  return true;
}

export type SendJob = {
  draftId: string;
  userId: string;
  replyType: ReplyType;
  text: string;
  recipientId: string;
  commentId: string;
  topLevelCommentId: string;
  deadline: string | null;
  account: {
    id: string;
    isTest: boolean;
    status: string;
    tokenEncrypted: string | null;
  };
};

export async function claimDraftForSending(
  db: Db,
  draftId: string,
): Promise<SendJob | null> {
  const { data, error } = await db
    .from("drafts")
    .update({ status: "sending" })
    .eq("id", draftId)
    .in("status", ["approved", "edited"])
    .select(
      "id, user_id, ig_account_id, event_id, reply_type, text, edited_text",
    );
  if (error) fail("Claiming the draft", error);
  const [draft] = data;
  if (!draft) return null;

  const [event, account] = await Promise.all([
    db
      .from("events")
      .select(
        "ig_event_id, sender_ig_id, parent_comment_id, received_at, conversation_id",
      )
      .eq("id", draft.event_id)
      .single(),
    db
      .from("ig_accounts")
      .select("id, is_test, status, access_token_encrypted")
      .eq("id", draft.ig_account_id)
      .single(),
  ]);
  if (event.error) fail("Loading the message", event.error);
  if (account.error) fail("Loading the account", account.error);

  const conversation = event.data.conversation_id
    ? await db
        .from("conversations")
        .select("reply_window_ends_at")
        .eq("id", event.data.conversation_id)
        .single()
    : null;
  if (conversation?.error) fail("Loading the conversation", conversation.error);

  const deadline = replyDeadline({
    replyType: draft.reply_type,
    conversationWindowEndsAt: conversation?.data.reply_window_ends_at ?? null,
    commentReceivedAt: event.data.received_at,
  });

  return {
    draftId: draft.id,
    userId: draft.user_id,
    replyType: draft.reply_type,
    text: draft.edited_text ?? draft.text,
    recipientId: event.data.sender_ig_id,
    commentId: event.data.ig_event_id,
    topLevelCommentId: event.data.parent_comment_id ?? event.data.ig_event_id,
    deadline: deadline?.toISOString() ?? null,
    account: {
      id: account.data.id,
      isTest: account.data.is_test,
      status: account.data.status,
      tokenEncrypted: account.data.access_token_encrypted,
    },
  };
}

export async function markSent(
  db: Db,
  job: SendJob,
  igMessageId: string,
): Promise<void> {
  const { error } = await db
    .from("drafts")
    .update({
      status: "sent",
      sent_at: new Date().toISOString(),
      ig_message_id: igMessageId,
      error: null,
    })
    .eq("id", job.draftId);
  if (error) fail("Saving the sent reply", error);
  await logAudit(db, {
    userId: job.userId,
    actorId: null,
    action: "reply.sent",
    entityType: "draft",
    entityId: job.draftId,
    details: { reply_type: job.replyType, ig_message_id: igMessageId },
  });
}

export async function markSendFailed(
  db: Db,
  draftId: string,
  message: string,
): Promise<string | null> {
  const { data, error } = await db
    .from("drafts")
    .update({ status: "failed", error: message.slice(0, 500) })
    .eq("id", draftId)
    .in("status", ["approved", "edited", "sending"])
    .select("user_id");
  if (error) fail("Saving the failed send", error);
  const [row] = data;
  if (row) {
    await logAudit(db, {
      userId: row.user_id,
      actorId: null,
      action: "reply.failed",
      entityType: "draft",
      entityId: draftId,
      details: { error: message.slice(0, 500) },
    });
  }
  return row?.user_id ?? null;
}

export async function markExpired(
  db: Db,
  draftId: string,
  userId: string,
): Promise<void> {
  const { data, error } = await db
    .from("drafts")
    .update({ status: "expired" })
    .eq("id", draftId)
    .in("status", ["pending", "approved", "edited", "sending"])
    .select("id");
  if (error) fail("Expiring the draft", error);
  if (data.length > 0) {
    await logAudit(db, {
      userId,
      actorId: null,
      action: "draft.expired",
      entityType: "draft",
      entityId: draftId,
    });
  }
}

export async function findDraftsPastDeadline(
  db: Db,
  now: Date,
): Promise<{ id: string; userId: string; deadline: string | null }[]> {
  const { data: drafts, error } = await db
    .from("drafts")
    .select("id, user_id, reply_type, event_id")
    .eq("status", "pending")
    .in("reply_type", ["dm", "private_reply"])
    .lt("expires_at", now.toISOString())
    .limit(200);
  if (error) fail("Finding expired drafts", error);
  if (drafts.length === 0) return [];

  const { data: events, error: eventsError } = await db
    .from("events")
    .select("id, received_at, conversation_id")
    .in(
      "id",
      drafts.map((d) => d.event_id),
    );
  if (eventsError) fail("Loading messages", eventsError);
  const conversationIds = [
    ...new Set(
      events.map((e) => e.conversation_id).filter((id) => id !== null),
    ),
  ];
  const { data: conversations, error: convError } = conversationIds.length
    ? await db
        .from("conversations")
        .select("id, reply_window_ends_at")
        .in("id", conversationIds)
    : { data: [], error: null };
  if (convError) fail("Loading conversations", convError);

  const eventById = new Map(events.map((e) => [e.id, e]));
  const windowById = new Map(
    conversations.map((c) => [c.id, c.reply_window_ends_at]),
  );
  const results: { id: string; userId: string; deadline: string | null }[] = [];
  for (const draft of drafts) {
    const event = eventById.get(draft.event_id);
    if (!event) continue;
    const deadline = replyDeadline({
      replyType: draft.reply_type,
      conversationWindowEndsAt: event.conversation_id
        ? (windowById.get(event.conversation_id) ?? null)
        : null,
      commentReceivedAt: event.received_at,
    });
    results.push({
      id: draft.id,
      userId: draft.user_id,
      deadline: deadline?.toISOString() ?? null,
    });
  }
  return results;
}

export async function extendDeadline(
  db: Db,
  draftId: string,
  deadline: string,
): Promise<void> {
  const { error } = await db
    .from("drafts")
    .update({ expires_at: deadline })
    .eq("id", draftId);
  if (error) fail("Updating the draft deadline", error);
}

export async function findStuckApprovedDrafts(
  db: Db,
  olderThan: Date,
): Promise<string[]> {
  const { data, error } = await db
    .from("drafts")
    .select("id")
    .in("status", ["approved", "edited"])
    .lt("decided_at", olderThan.toISOString())
    .limit(100);
  if (error) fail("Finding unsent approved drafts", error);
  return data.map((d) => d.id);
}
