import { z } from "zod";

export type IncomingEvent = {
  channel: "dm" | "comment";
  accountIgId: string;
  eventId: string;
  senderId: string;
  senderUsername: string | null;
  text: string | null;
  threadId: string;
  mediaId: string | null;
  mediaProductType: string | null;
  parentCommentId: string | null;
  receivedAt: Date;
  raw: Record<string, unknown>;
};

export type OwnerReply = {
  channel: "dm" | "comment";
  accountIgId: string;
  messageId: string;
  threadId: string;
  text: string | null;
  sentAt: Date;
  raw: Record<string, unknown>;
};

export type ParsedWebhook = {
  events: IncomingEvent[];
  ownerReplies: OwnerReply[];
};

const idObject = z.object({ id: z.string() }).loose();

const messagingItem = z
  .object({
    sender: idObject,
    recipient: idObject,
    timestamp: z.number().optional(),
    message: z
      .object({
        mid: z.string(),
        text: z.string().optional(),
        is_echo: z.boolean().optional(),
        is_self: z.boolean().optional(),
        is_deleted: z.boolean().optional(),
        is_unsupported: z.boolean().optional(),
      })
      .loose()
      .optional(),
  })
  .loose();

const commentValue = z
  .object({
    // The docs use comment_id; older payloads and examples use id.
    comment_id: z.string().optional(),
    id: z.string().optional(),
    text: z.string().optional(),
    parent_id: z.string().optional(),
    from: z.object({ id: z.string(), username: z.string().optional() }).loose(),
    media: z
      .object({
        id: z.string(),
        media_product_type: z.string().optional(),
      })
      .loose()
      .optional(),
  })
  .loose();

const change = z.object({ field: z.string(), value: z.unknown() }).loose();

const entry = z
  .object({
    id: z.string(),
    time: z.number().optional(),
    messaging: z.array(z.unknown()).optional(),
    changes: z.array(z.unknown()).optional(),
  })
  .loose();

const payloadSchema = z
  .object({ object: z.string(), entry: z.array(z.unknown()) })
  .loose();

export function toDate(time: number | undefined, fallback = new Date()) {
  if (time === undefined) return fallback;
  return new Date(time < 1e12 ? time * 1000 : time);
}

export function parseWebhookPayload(
  body: unknown,
  now = new Date(),
): IncomingEvent[] {
  return parseWebhook(body, now).events;
}

export function parseWebhook(body: unknown, now = new Date()): ParsedWebhook {
  const events: IncomingEvent[] = [];
  const ownerReplies: OwnerReply[] = [];
  const payload = payloadSchema.safeParse(body);
  if (!payload.success || payload.data.object !== "instagram") {
    return { events, ownerReplies };
  }

  for (const rawEntry of payload.data.entry) {
    const parsedEntry = entry.safeParse(rawEntry);
    if (!parsedEntry.success) continue;
    const { id: accountIgId, time } = parsedEntry.data;

    for (const rawItem of parsedEntry.data.messaging ?? []) {
      const item = messagingItem.safeParse(rawItem);
      if (!item.success) continue;
      const reply = toOwnerDm(accountIgId, item.data, now);
      if (reply) ownerReplies.push(reply);
      const event = reply ? null : toDmEvent(accountIgId, item.data, now);
      if (event) events.push(event);
    }

    for (const rawChange of parsedEntry.data.changes ?? []) {
      const parsedChange = change.safeParse(rawChange);
      if (!parsedChange.success || parsedChange.data.field !== "comments") {
        continue;
      }
      const value = commentValue.safeParse(parsedChange.data.value);
      if (!value.success) continue;
      const sentAt = toDate(time, now);
      if (value.data.from.id === accountIgId) {
        const reply = toOwnerComment(
          accountIgId,
          value.data,
          sentAt,
          parsedChange.data,
        );
        if (reply) ownerReplies.push(reply);
        continue;
      }
      const event = toCommentEvent(
        accountIgId,
        value.data,
        sentAt,
        parsedChange.data,
      );
      if (event) events.push(event);
    }
  }

  return { events, ownerReplies };
}

function toOwnerDm(
  accountIgId: string,
  item: z.infer<typeof messagingItem>,
  now: Date,
): OwnerReply | null {
  const { message } = item;
  if (!message || message.is_self) return null;
  if (!message.is_echo && item.sender.id !== accountIgId) return null;
  if (message.is_deleted || message.is_unsupported) return null;
  return {
    channel: "dm",
    accountIgId,
    messageId: message.mid,
    // The customer it was sent to.
    threadId: item.recipient.id,
    text: message.text ?? null,
    sentAt: toDate(item.timestamp, now),
    raw: item as Record<string, unknown>,
  };
}

function toOwnerComment(
  accountIgId: string,
  value: z.infer<typeof commentValue>,
  sentAt: Date,
  raw: Record<string, unknown>,
): OwnerReply | null {
  const commentId = value.comment_id ?? value.id;
  if (!commentId || !value.parent_id) return null;
  return {
    channel: "comment",
    accountIgId,
    messageId: commentId,
    threadId: value.parent_id,
    text: value.text ?? null,
    sentAt,
    raw,
  };
}

function toDmEvent(
  accountIgId: string,
  item: z.infer<typeof messagingItem>,
  now: Date,
): IncomingEvent | null {
  const { message } = item;
  // Reads, reactions, postbacks and other non-message items.
  if (!message) return null;
  // Messages our own account sent are owner replies (toOwnerDm).
  if (message.is_echo || message.is_self) return null;
  if (item.sender.id === accountIgId) return null;
  if (message.is_deleted || message.is_unsupported) return null;

  return {
    channel: "dm",
    accountIgId,
    eventId: message.mid,
    senderId: item.sender.id,
    senderUsername: null,
    text: message.text ?? null,
    threadId: item.sender.id,
    mediaId: null,
    mediaProductType: null,
    parentCommentId: null,
    receivedAt: toDate(item.timestamp, now),
    raw: item as Record<string, unknown>,
  };
}

function toCommentEvent(
  accountIgId: string,
  value: z.infer<typeof commentValue>,
  receivedAt: Date,
  raw: Record<string, unknown>,
): IncomingEvent | null {
  const commentId = value.comment_id ?? value.id;
  if (!commentId) return null;
  // Our own replies under our posts are owner replies (toOwnerComment).
  if (value.from.id === accountIgId) return null;

  return {
    channel: "comment",
    accountIgId,
    eventId: commentId,
    senderId: value.from.id,
    senderUsername: value.from.username ?? null,
    text: value.text ?? null,
    threadId: value.parent_id ?? commentId,
    mediaId: value.media?.id ?? null,
    mediaProductType: value.media?.media_product_type ?? null,
    parentCommentId: value.parent_id ?? null,
    receivedAt,
    raw,
  };
}
