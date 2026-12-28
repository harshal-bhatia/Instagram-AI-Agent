import { describe, expect, it } from "vitest";

import {
  replyDeadline,
  replyTooLong,
  shouldAutoSend,
  type ApprovalSettings,
  type DraftForApproval,
} from "@/server/approval/rules";

const askAll: ApprovalSettings = {
  requireApprovalDms: true,
  requireApprovalComments: true,
  autoSendIntents: [],
};

function draft(overrides: Partial<DraftForApproval> = {}): DraftForApproval {
  return {
    channel: "dm",
    intent: "price_question",
    confidence: 0.9,
    needsHuman: false,
    ...overrides,
  };
}

describe("shouldAutoSend", () => {
  it("waits for approval by default", () => {
    expect(shouldAutoSend(draft(), askAll)).toBe(false);
  });

  it("sends intents the owner chose", () => {
    const settings = { ...askAll, autoSendIntents: ["price_question"] };
    expect(shouldAutoSend(draft(), settings)).toBe(true);
    expect(shouldAutoSend(draft({ intent: "shipping" }), settings)).toBe(false);
  });

  it("sends everything on a channel when approval is off for it", () => {
    const settings = { ...askAll, requireApprovalComments: false };
    expect(
      shouldAutoSend(draft({ channel: "comment", intent: "other" }), settings),
    ).toBe(true);
    expect(
      shouldAutoSend(draft({ channel: "dm", intent: "other" }), settings),
    ).toBe(false);
  });

  it("never sends drafts flagged for a human", () => {
    const sendAll = { ...askAll, requireApprovalDms: false };
    expect(shouldAutoSend(draft({ needsHuman: true }), sendAll)).toBe(false);
  });

  it("never sends below the confidence bar", () => {
    const sendAll = { ...askAll, requireApprovalDms: false };
    expect(shouldAutoSend(draft({ confidence: 0.79 }), sendAll)).toBe(false);
    expect(shouldAutoSend(draft({ confidence: 0.8 }), sendAll)).toBe(true);
  });

  it.each(["complaint", "refund_request", "collaboration"])(
    "never sends %s, even if settings say so",
    (intent) => {
      const settings = {
        requireApprovalDms: false,
        requireApprovalComments: false,
        autoSendIntents: [intent],
      };
      expect(shouldAutoSend(draft({ intent }), settings)).toBe(false);
    },
  );

  it("ignores intents that can't be auto-sent even if saved", () => {
    const settings = { ...askAll, autoSendIntents: ["other"] };
    expect(shouldAutoSend(draft({ intent: "other" }), settings)).toBe(false);
  });
});

describe("replyDeadline", () => {
  const commentReceivedAt = "2026-12-10T10:00:00.000Z";

  it("uses the conversation window for DMs", () => {
    expect(
      replyDeadline({
        replyType: "dm",
        conversationWindowEndsAt: "2026-12-11T10:00:00.000Z",
        commentReceivedAt,
      })?.toISOString(),
    ).toBe("2026-12-11T10:00:00.000Z");
  });

  it("gives private replies 7 days from the comment", () => {
    expect(
      replyDeadline({
        replyType: "private_reply",
        conversationWindowEndsAt: null,
        commentReceivedAt,
      })?.toISOString(),
    ).toBe("2026-12-17T10:00:00.000Z");
  });

  it("puts no limit on public comment replies", () => {
    expect(
      replyDeadline({
        replyType: "comment_reply",
        conversationWindowEndsAt: "2026-12-11T10:00:00.000Z",
        commentReceivedAt,
      }),
    ).toBeNull();
  });
});

describe("replyTooLong", () => {
  it("counts bytes, not characters", () => {
    expect(replyTooLong("a".repeat(1000))).toBe(false);
    expect(replyTooLong("a".repeat(1001))).toBe(true);
    // 334 Devanagari letters = 1002 bytes.
    expect(replyTooLong("क".repeat(334))).toBe(true);
  });
});
