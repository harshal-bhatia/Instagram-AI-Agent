import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database, Json } from "@/db/types";

import type { InstagramProfile } from "./api";
import type { IncomingEvent, OwnerReply } from "./webhook-parser";

export type Db = SupabaseClient<Database>;

const HOUR = 60 * 60 * 1000;
const DM_REPLY_WINDOW = 24 * HOUR;
const COMMENT_REPLY_WINDOW = 7 * 24 * HOUR;
const LONG_LIVED_TOKEN_LIFETIME = 60 * 24 * HOUR;

type QueryResult<T> = { data: T; error: { message: string } | null };

function fail(what: string, error: { message: string }): never {
  throw new Error(`${what}: ${error.message}`);
}

function must<T>(result: QueryResult<T>, what: string): NonNullable<T> {
  if (result.error) fail(what, result.error);
  return result.data as NonNullable<T>;
}

function maybe<T>(result: QueryResult<T>, what: string): T {
  if (result.error) fail(what, result.error);
  return result.data;
}

function check(result: { error: { message: string } | null }, what: string) {
  if (result.error) fail(what, result.error);
}

export async function logAudit(
  db: Db,
  entry: {
    userId: string;
    actorId: string | null;
    action: string;
    entityType: string;
    entityId?: string | null;
    details?: Json;
  },
) {
  check(
    await db.from("audit_log").insert({
      user_id: entry.userId,
      actor_id: entry.actorId,
      action: entry.action,
      entity_type: entry.entityType,
      entity_id: entry.entityId ?? null,
      details: entry.details ?? {},
    }),
    "Writing the audit log",
  );
}

export type IngestResult = {
  stored: number;
  storedEventIds: string[];
  duplicates: number;
  skipped: number;
};

export async function ingestEvents(
  db: Db,
  events: IncomingEvent[],
): Promise<IngestResult> {
  const result: IngestResult = {
    stored: 0,
    storedEventIds: [],
    duplicates: 0,
    skipped: 0,
  };
  if (events.length === 0) return result;

  const igIds = [...new Set(events.map((e) => e.accountIgId))];
  const accounts = must(
    await db
      .from("ig_accounts")
      .select("id, user_id, ig_user_id, status")
      .in("ig_user_id", igIds)
      .neq("status", "disconnected"),
    "Looking up Instagram accounts",
  );
  const byIgId = new Map(accounts.map((a) => [a.ig_user_id, a]));

  for (const event of events) {
    const account = byIgId.get(event.accountIgId);
    if (!account) {
      result.skipped++;
      continue;
    }

    const conversation = await saveConversation(db, account, event);

    const inserted = must(
      await db
        .from("events")
        .upsert(
          {
            user_id: account.user_id,
            ig_account_id: account.id,
            conversation_id: conversation.id,
            channel: event.channel,
            ig_event_id: event.eventId,
            sender_ig_id: event.senderId,
            sender_username: event.senderUsername,
            text: event.text,
            media_id: event.mediaId,
            parent_comment_id: event.parentCommentId,
            raw: event.raw as Json,
            received_at: event.receivedAt.toISOString(),
          },
          { onConflict: "ig_account_id,ig_event_id", ignoreDuplicates: true },
        )
        .select("id"),
      "Saving the event",
    );

    const [stored] = inserted;
    if (stored) {
      result.stored++;
      result.storedEventIds.push(stored.id);
    } else result.duplicates++;
  }

  return result;
}

async function saveConversation(
  db: Db,
  account: { id: string; user_id: string },
  event: IncomingEvent,
): Promise<{ id: string }> {
  const thread = {
    ig_account_id: account.id,
    channel: event.channel,
    external_id: event.threadId,
  };
  const window =
    event.channel === "dm" ? DM_REPLY_WINDOW : COMMENT_REPLY_WINDOW;
  const activity = {
    ...(event.mediaId && { media_id: event.mediaId }),
    last_message_at: event.receivedAt.toISOString(),
    reply_window_ends_at: new Date(
      event.receivedAt.getTime() + window,
    ).toISOString(),
  };

  check(
    await db.from("conversations").upsert(
      {
        ...thread,
        user_id: account.user_id,
        participant_ig_id: event.senderId,
        participant_username: event.senderUsername,
        ...activity,
      },
      {
        onConflict: "ig_account_id,channel,external_id",
        ignoreDuplicates: true,
      },
    ),
    "Saving the conversation",
  );

  const conversation = must(
    await db
      .from("conversations")
      .update(activity)
      .eq("ig_account_id", thread.ig_account_id)
      .eq("channel", thread.channel)
      .eq("external_id", thread.external_id)
      .select("id, participant_ig_id")
      .single(),
    "Updating the conversation",
  );

  if (
    event.senderUsername &&
    conversation.participant_ig_id === event.senderId
  ) {
    check(
      await db
        .from("conversations")
        .update({ participant_username: event.senderUsername })
        .eq("id", conversation.id),
      "Saving the customer's username",
    );
  }
  return conversation;
}

export async function ingestOwnerReplies(
  db: Db,
  replies: OwnerReply[],
): Promise<number> {
  if (replies.length === 0) return 0;

  const igIds = [...new Set(replies.map((r) => r.accountIgId))];
  const accounts = must(
    await db
      .from("ig_accounts")
      .select("id, user_id, ig_user_id")
      .in("ig_user_id", igIds)
      .neq("status", "disconnected"),
    "Looking up Instagram accounts",
  );
  const byIgId = new Map(accounts.map((a) => [a.ig_user_id, a]));

  const rows = replies.flatMap((reply) => {
    const account = byIgId.get(reply.accountIgId);
    if (!account) return [];
    return [
      {
        user_id: account.user_id,
        ig_account_id: account.id,
        channel: reply.channel,
        thread_id: reply.threadId,
        ig_message_id: reply.messageId,
        text: reply.text,
        raw: reply.raw as Json,
        sent_at: reply.sentAt.toISOString(),
      },
    ];
  });
  if (rows.length === 0) return 0;

  const { data, error } = await db
    .from("owner_replies")
    .upsert(rows, {
      onConflict: "ig_account_id,ig_message_id",
      ignoreDuplicates: true,
    })
    .select("id");
  if (error) fail("Saving the shop's own replies", error);
  return data.length;
}

export type SaveAccountResult =
  | { ok: true; accountId: string }
  | { ok: false; reason: "owned_by_another_user" };

export async function saveConnectedAccount(
  db: Db,
  input: {
    userId: string;
    profile: InstagramProfile;
    encryptedToken: string;
    expiresInSeconds: number;
  },
): Promise<SaveAccountResult> {
  const { userId, profile } = input;

  const existing = maybe(
    await db
      .from("ig_accounts")
      .select("id, user_id")
      .eq("ig_user_id", profile.user_id)
      .maybeSingle(),
    "Checking for an existing account",
  );
  if (existing && existing.user_id !== userId) {
    return { ok: false, reason: "owned_by_another_user" };
  }

  check(
    await db
      .from("ig_accounts")
      .update({ status: "disconnected", access_token_encrypted: null })
      .eq("user_id", userId)
      .eq("is_test", false)
      .neq("status", "disconnected")
      .neq("ig_user_id", profile.user_id),
    "Disconnecting previous accounts",
  );

  const account = must(
    await db
      .from("ig_accounts")
      .upsert(
        {
          user_id: userId,
          ig_user_id: profile.user_id,
          ig_app_scoped_id: profile.id,
          username: profile.username,
          display_name: profile.name ?? null,
          profile_picture_url: profile.profile_picture_url ?? null,
          access_token_encrypted: input.encryptedToken,
          token_expires_at: new Date(
            Date.now() + input.expiresInSeconds * 1000,
          ).toISOString(),
          status: "active",
          connected_at: new Date().toISOString(),
          is_test: false,
        },
        { onConflict: "ig_user_id" },
      )
      .select("id")
      .single(),
    "Saving the Instagram account",
  );

  await logAudit(db, {
    userId,
    actorId: userId,
    action: "instagram.connected",
    entityType: "ig_account",
    entityId: account.id,
    details: { username: profile.username },
  });

  return { ok: true, accountId: account.id };
}

export async function disconnectAccount(
  db: Db,
  userId: string,
  accountId: string,
) {
  const updated = must(
    await db
      .from("ig_accounts")
      .update({ status: "disconnected", access_token_encrypted: null })
      .eq("id", accountId)
      .eq("user_id", userId)
      .select("id"),
    "Disconnecting the account",
  );
  if (updated.length === 0) return false;

  await logAudit(db, {
    userId,
    actorId: userId,
    action: "instagram.disconnected",
    entityType: "ig_account",
    entityId: accountId,
  });
  return true;
}

async function findAccountsByAnyInstagramId(db: Db, instagramUserId: string) {
  const [byAccountIdResult, byAppScopedIdResult] = await Promise.all([
    db
      .from("ig_accounts")
      .select("id, user_id")
      .eq("ig_user_id", instagramUserId),
    db
      .from("ig_accounts")
      .select("id, user_id")
      .eq("ig_app_scoped_id", instagramUserId),
  ]);
  const byAccountId = must(byAccountIdResult, "Finding accounts");
  const byAppScopedId = must(byAppScopedIdResult, "Finding accounts");
  const all = new Map([...byAccountId, ...byAppScopedId].map((a) => [a.id, a]));
  return [...all.values()];
}

export async function deauthorizeInstagramUser(
  db: Db,
  instagramUserId: string,
) {
  const accounts = await findAccountsByAnyInstagramId(db, instagramUserId);
  for (const account of accounts) {
    check(
      await db
        .from("ig_accounts")
        .update({ status: "disconnected", access_token_encrypted: null })
        .eq("id", account.id),
      "Deauthorizing the account",
    );
    await logAudit(db, {
      userId: account.user_id,
      actorId: null,
      action: "instagram.deauthorized",
      entityType: "ig_account",
      entityId: account.id,
    });
  }
  return accounts.length;
}

export async function deleteInstagramUserData(
  db: Db,
  instagramUserId: string,
  confirmationCode: string,
) {
  const accounts = await findAccountsByAnyInstagramId(db, instagramUserId);
  if (accounts.length > 0) {
    check(
      await db
        .from("ig_accounts")
        .delete()
        .in(
          "id",
          accounts.map((a) => a.id),
        ),
      "Deleting Instagram data",
    );
  }
  check(
    await db.from("data_deletion_requests").insert({
      confirmation_code: confirmationCode,
      instagram_user_id: instagramUserId,
      accounts_deleted: accounts.length,
    }),
    "Recording the deletion request",
  );
  return accounts.length;
}

export async function createTestAccount(
  db: Db,
  userId: string,
  encryptedToken: string,
) {
  const existing = await findTestAccount(db, userId);
  if (existing) return existing;

  const suffix = Math.floor(Math.random() * 1e9).toString();
  const account = must(
    await db
      .from("ig_accounts")
      .insert({
        user_id: userId,
        ig_user_id: `test_${suffix}`,
        ig_app_scoped_id: null,
        username: "test.shop",
        display_name: "Test Shop",
        access_token_encrypted: encryptedToken,
        token_expires_at: new Date(
          Date.now() + LONG_LIVED_TOKEN_LIFETIME,
        ).toISOString(),
        is_test: true,
      })
      .select("id, ig_user_id, username")
      .single(),
    "Creating the test account",
  );

  await logAudit(db, {
    userId,
    actorId: userId,
    action: "instagram.test_account_created",
    entityType: "ig_account",
    entityId: account.id,
  });
  return account;
}

export async function findTestAccount(db: Db, userId: string) {
  return maybe(
    await db
      .from("ig_accounts")
      .select("id, ig_user_id, username")
      .eq("user_id", userId)
      .eq("is_test", true)
      .eq("status", "active")
      .order("connected_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    "Finding the test account",
  );
}

export async function findAccountsNeedingRefresh(db: Db, expiresBefore: Date) {
  return must(
    await db
      .from("ig_accounts")
      .select("id, user_id, access_token_encrypted, token_expires_at")
      .eq("status", "active")
      .eq("is_test", false)
      .not("access_token_encrypted", "is", null)
      .lt("token_expires_at", expiresBefore.toISOString())
      .lt("connected_at", new Date(Date.now() - 24 * HOUR).toISOString()),
    "Finding tokens to renew",
  );
}

export async function saveRefreshedToken(
  db: Db,
  accountId: string,
  encryptedToken: string,
  expiresInSeconds: number,
) {
  check(
    await db
      .from("ig_accounts")
      .update({
        access_token_encrypted: encryptedToken,
        token_expires_at: new Date(
          Date.now() + expiresInSeconds * 1000,
        ).toISOString(),
      })
      .eq("id", accountId),
    "Saving the renewed token",
  );
}

export async function markTokenExpired(
  db: Db,
  accountId: string,
  userId: string,
) {
  check(
    await db
      .from("ig_accounts")
      .update({ status: "token_expired" })
      .eq("id", accountId),
    "Marking the token as expired",
  );
  await logAudit(db, {
    userId,
    actorId: null,
    action: "instagram.token_expired",
    entityType: "ig_account",
    entityId: accountId,
  });
}
