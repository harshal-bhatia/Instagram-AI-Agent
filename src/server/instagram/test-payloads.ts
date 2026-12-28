import { randomUUID } from "node:crypto";

export function buildDmPayload(input: {
  accountIgId: string;
  senderId: string;
  text: string;
  messageId?: string;
  timestamp?: number;
}) {
  const timestamp = input.timestamp ?? Date.now();
  return {
    object: "instagram",
    entry: [
      {
        id: input.accountIgId,
        time: timestamp,
        messaging: [
          {
            sender: { id: input.senderId },
            recipient: { id: input.accountIgId },
            timestamp,
            message: {
              mid: input.messageId ?? `test_mid_${randomUUID()}`,
              text: input.text,
            },
          },
        ],
      },
    ],
  };
}

export function buildCommentPayload(input: {
  accountIgId: string;
  senderId: string;
  senderUsername: string;
  text: string;
  mediaId?: string;
  commentId?: string;
  parentId?: string;
  time?: number;
}) {
  return {
    object: "instagram",
    entry: [
      {
        id: input.accountIgId,
        time: input.time ?? Math.floor(Date.now() / 1000),
        changes: [
          {
            field: "comments",
            value: {
              from: { id: input.senderId, username: input.senderUsername },
              comment_id: input.commentId ?? `test_comment_${randomUUID()}`,
              ...(input.parentId && { parent_id: input.parentId }),
              text: input.text,
              media: {
                id: input.mediaId ?? "test_media_1",
                media_product_type: "REELS",
              },
            },
          },
        ],
      },
    ],
  };
}

export function buildOwnerDmPayload(input: {
  accountIgId: string;
  customerId: string;
  text: string;
  messageId?: string;
  timestamp?: number;
}) {
  const timestamp = input.timestamp ?? Date.now();
  return {
    object: "instagram",
    entry: [
      {
        id: input.accountIgId,
        time: timestamp,
        messaging: [
          {
            sender: { id: input.accountIgId },
            recipient: { id: input.customerId },
            timestamp,
            message: {
              mid: input.messageId ?? `test_mid_${randomUUID()}`,
              text: input.text,
              is_echo: true,
            },
          },
        ],
      },
    ],
  };
}
