import { describe, expect, it } from "vitest";

import { parseWebhookPayload, toDate } from "@/server/instagram/webhook-parser";
import {
  buildCommentPayload,
  buildDmPayload,
} from "@/server/instagram/test-payloads";

const ACCOUNT = "17841400000000001";
const CUSTOMER = "998877665544";

describe("parseWebhookPayload: direct messages", () => {
  it("turns an incoming DM into an event", () => {
    const [event] = parseWebhookPayload(
      buildDmPayload({
        accountIgId: ACCOUNT,
        senderId: CUSTOMER,
        text: "Price of the blue hoodie?",
        messageId: "mid.1",
        timestamp: 1765600000000,
      }),
    );
    expect(event).toMatchObject({
      channel: "dm",
      accountIgId: ACCOUNT,
      eventId: "mid.1",
      senderId: CUSTOMER,
      text: "Price of the blue hoodie?",
      threadId: CUSTOMER,
      receivedAt: new Date(1765600000000),
    });
  });

  it("keeps attachment-only messages with no text", () => {
    const payload = buildDmPayload({
      accountIgId: ACCOUNT,
      senderId: CUSTOMER,
      text: "x",
    });
    const message = payload.entry[0]!.messaging[0]!.message as Record<
      string,
      unknown
    >;
    delete message.text;
    message.attachments = [{ type: "image", payload: { url: "https://x" } }];
    const [event] = parseWebhookPayload(payload);
    expect(event?.text).toBeNull();
  });

  it.each(["is_echo", "is_self", "is_deleted", "is_unsupported"])(
    "drops messages flagged %s",
    (flag) => {
      const payload = buildDmPayload({
        accountIgId: ACCOUNT,
        senderId: CUSTOMER,
        text: "hi",
      });
      Object.assign(payload.entry[0]!.messaging[0]!.message, { [flag]: true });
      expect(parseWebhookPayload(payload)).toEqual([]);
    },
  );

  it("drops messages our own account sent", () => {
    expect(
      parseWebhookPayload(
        buildDmPayload({ accountIgId: ACCOUNT, senderId: ACCOUNT, text: "hi" }),
      ),
    ).toEqual([]);
  });

  it("ignores read receipts and reactions", () => {
    const payload = {
      object: "instagram",
      entry: [
        {
          id: ACCOUNT,
          time: 1765600000000,
          messaging: [
            {
              sender: { id: CUSTOMER },
              recipient: { id: ACCOUNT },
              timestamp: 1765600000000,
              read: { mid: "mid.1" },
            },
            {
              sender: { id: CUSTOMER },
              recipient: { id: ACCOUNT },
              timestamp: 1765600000000,
              reaction: { mid: "mid.1", action: "react", emoji: "❤" },
            },
          ],
        },
      ],
    };
    expect(parseWebhookPayload(payload)).toEqual([]);
  });
});

describe("parseWebhookPayload: comments", () => {
  it("turns a comment on a reel into an event", () => {
    const [event] = parseWebhookPayload(
      buildCommentPayload({
        accountIgId: ACCOUNT,
        senderId: CUSTOMER,
        senderUsername: "shopper",
        text: "Do you ship to Pune?",
        commentId: "c1",
        mediaId: "m1",
        time: 1765600000,
      }),
    );
    expect(event).toMatchObject({
      channel: "comment",
      eventId: "c1",
      senderUsername: "shopper",
      text: "Do you ship to Pune?",
      threadId: "c1",
      mediaId: "m1",
      mediaProductType: "REELS",
      parentCommentId: null,
      receivedAt: new Date(1765600000 * 1000),
    });
  });

  it("groups a reply under its top-level comment", () => {
    const [event] = parseWebhookPayload(
      buildCommentPayload({
        accountIgId: ACCOUNT,
        senderId: CUSTOMER,
        senderUsername: "shopper",
        text: "Any update?",
        commentId: "c2",
        parentId: "c1",
      }),
    );
    expect(event).toMatchObject({ threadId: "c1", parentCommentId: "c1" });
  });

  it("accepts the older 'id' field instead of comment_id", () => {
    const payload = buildCommentPayload({
      accountIgId: ACCOUNT,
      senderId: CUSTOMER,
      senderUsername: "shopper",
      text: "hi",
    });
    const value = payload.entry[0]!.changes[0]!.value as Record<
      string,
      unknown
    >;
    delete value.comment_id;
    value.id = "legacy-id";
    expect(parseWebhookPayload(payload)[0]?.eventId).toBe("legacy-id");
  });

  it("drops our own replies", () => {
    expect(
      parseWebhookPayload(
        buildCommentPayload({
          accountIgId: ACCOUNT,
          senderId: ACCOUNT,
          senderUsername: "our.shop",
          text: "Thanks!",
        }),
      ),
    ).toEqual([]);
  });

  it("ignores other fields such as mentions", () => {
    const payload = buildCommentPayload({
      accountIgId: ACCOUNT,
      senderId: CUSTOMER,
      senderUsername: "shopper",
      text: "hi",
    });
    payload.entry[0]!.changes[0]!.field = "mentions";
    expect(parseWebhookPayload(payload)).toEqual([]);
  });
});

describe("parseWebhookPayload: robustness", () => {
  it.each([
    ["null", null],
    ["a string", "hello"],
    ["another object type", { object: "page", entry: [] }],
    ["no entries", { object: "instagram" }],
  ])("returns nothing for %s", (_label, body) => {
    expect(parseWebhookPayload(body)).toEqual([]);
  });

  it("skips a malformed entry but keeps valid ones", () => {
    const good = buildDmPayload({
      accountIgId: ACCOUNT,
      senderId: CUSTOMER,
      text: "hi",
    });
    const payload = {
      object: "instagram",
      entry: [{ nonsense: true }, ...good.entry],
    };
    expect(parseWebhookPayload(payload)).toHaveLength(1);
  });

  it("handles several events in one delivery", () => {
    const dm = buildDmPayload({
      accountIgId: ACCOUNT,
      senderId: CUSTOMER,
      text: "a",
    });
    const comment = buildCommentPayload({
      accountIgId: ACCOUNT,
      senderId: CUSTOMER,
      senderUsername: "s",
      text: "b",
    });
    const events = parseWebhookPayload({
      object: "instagram",
      entry: [...dm.entry, ...comment.entry],
    });
    expect(events.map((e) => e.channel)).toEqual(["dm", "comment"]);
  });
});

describe("toDate", () => {
  it("reads seconds and milliseconds", () => {
    expect(toDate(1765600000).getTime()).toBe(1765600000000);
    expect(toDate(1765600000123).getTime()).toBe(1765600000123);
  });

  it("falls back when missing", () => {
    const fallback = new Date(0);
    expect(toDate(undefined, fallback)).toBe(fallback);
  });
});
