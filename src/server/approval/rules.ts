import type { ReplyType } from "@/db/types";

import { ALWAYS_HUMAN_INTENTS, type Intent } from "../ai/schema";

export const AUTO_SENDABLE_INTENTS = [
  "price_question",
  "availability",
  "product_info",
  "shipping",
  "order_status",
  "compliment",
  "greeting",
] as const satisfies readonly Intent[];

export const AUTO_SEND_MIN_CONFIDENCE = 0.8;

export type ApprovalSettings = {
  requireApprovalDms: boolean;
  requireApprovalComments: boolean;
  autoSendIntents: string[];
};

export type DraftForApproval = {
  channel: "dm" | "comment";
  intent: string;
  confidence: number;
  needsHuman: boolean;
};

export function shouldAutoSend(
  draft: DraftForApproval,
  settings: ApprovalSettings,
): boolean {
  if (draft.needsHuman) return false;
  if (draft.confidence < AUTO_SEND_MIN_CONFIDENCE) return false;
  if ((ALWAYS_HUMAN_INTENTS as readonly string[]).includes(draft.intent)) {
    return false;
  }

  const requireApproval =
    draft.channel === "dm"
      ? settings.requireApprovalDms
      : settings.requireApprovalComments;
  if (!requireApproval) return true;

  return (
    (AUTO_SENDABLE_INTENTS as readonly string[]).includes(draft.intent) &&
    settings.autoSendIntents.includes(draft.intent)
  );
}

const HOUR = 60 * 60 * 1000;
export const PRIVATE_REPLY_WINDOW_MS = 7 * 24 * HOUR;

export function replyDeadline(input: {
  replyType: ReplyType;
  conversationWindowEndsAt: string | null;
  commentReceivedAt: string;
}): Date | null {
  switch (input.replyType) {
    case "dm":
      return input.conversationWindowEndsAt
        ? new Date(input.conversationWindowEndsAt)
        : null;
    case "private_reply":
      return new Date(
        new Date(input.commentReceivedAt).getTime() + PRIVATE_REPLY_WINDOW_MS,
      );
    case "comment_reply":
      return null;
  }
}

export const MAX_REPLY_BYTES = 1000;

export function replyTooLong(text: string): boolean {
  return new TextEncoder().encode(text).length > MAX_REPLY_BYTES;
}
