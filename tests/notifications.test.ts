import { describe, expect, it, vi } from "vitest";

import { makeDecision } from "@/server/approval/decide";
import {
  EmailError,
  renderAdminProblemEmail,
  renderDraftEmail,
  renderOwnerProblemEmail,
  renderSummaryEmail,
  sendEmail,
} from "@/server/notifications/email";
import {
  createLinkSigner,
  parseReviewAction,
} from "@/server/notifications/links";
import {
  deadlineText,
  type DraftNotice,
  statusText,
  truncate,
} from "@/server/notifications/notice";
import { PROBLEMS } from "@/server/notifications/problems";
const KEY = Buffer.alloc(32, 7).toString("base64");
const DRAFT_ID = "3f2b8c1e-9a4d-4e6f-8b2a-1c3d5e7f9a0b";

function notice(overrides: Partial<DraftNotice> = {}): DraftNotice {
  return {
    draftId: DRAFT_ID,
    userId: "user-1",
    status: "pending",
    channel: "dm",
    replyType: "dm",
    customer: "@riya",
    account: "@acme",
    message: "Is the <blue> mug & saucer in stock?",
    reply: "Yes! The blue mug is in stock.",
    intent: "availability",
    needsHuman: false,
    reason: null,
    expiresAt: "2026-12-16T10:00:00.000Z",
    decidedVia: null,
    error: null,
    timeZone: "Asia/Kolkata",
    ...overrides,
  };
}

describe("review links", () => {
  const signer = createLinkSigner(KEY);
  const now = new Date("2026-12-15T00:00:00Z");
  const later = new Date("2026-12-20T00:00:00Z");

  it("names the draft it was made for, until it expires", () => {
    const token = signer.sign(DRAFT_ID, later);
    expect(token.length).toBeLessThan(60);
    expect(signer.verify(token, now)).toBe(DRAFT_ID);
    expect(signer.verify(token, new Date("2026-12-21T00:00:00Z"))).toBeNull();
  });

  it("rejects a changed token or one signed with another key", () => {
    const token = signer.sign(DRAFT_ID, later);
    const [payload, signature] = token.split(".");
    const otherDraft = signer.sign(
      "00000000-0000-4000-8000-000000000001",
      later,
    );
    expect(
      signer.verify(`${otherDraft.split(".")[0]}.${signature}`, now),
    ).toBeNull();
    expect(
      signer.verify(`${payload}.${signature.slice(0, -2)}AA`, now),
    ).toBeNull();
    const other = createLinkSigner(Buffer.alloc(32, 9).toString("base64"));
    expect(other.verify(token, now)).toBeNull();
    expect(signer.verify("nonsense", now)).toBeNull();
    expect(signer.verify(`${token}.extra`, now)).toBeNull();
  });
});

describe("notice wording", () => {
  it("cuts long text at a word", () => {
    expect(truncate("one two three four five six", 20)).toBe(
      "one two three four…",
    );
    expect(truncate("short", 12)).toBe("short");
  });

  it("shows the deadline in the owner's time zone", () => {
    expect(deadlineText(notice())).toBe("Reply by Wed 3:30 PM");
    expect(deadlineText(notice({ expiresAt: null }))).toBeNull();
  });

  it("says what happened and where", () => {
    expect(statusText(notice())).toBeNull();
    expect(
      statusText(notice({ status: "sent", decidedVia: "dashboard" })),
    ).toBe("Sent (approved on the dashboard).");
    expect(
      statusText(notice({ status: "rejected", decidedVia: "email" })),
    ).toBe("Rejected from the email.");
  });
});

describe("email", () => {
  it("escapes HTML and links to the review page", () => {
    const email = renderDraftEmail(
      notice({ needsHuman: true, reason: "Asks about a refund" }),
      {
        review: "https://app.example.com/review/abc",
        inbox: "https://app.example.com/dashboard/inbox",
        settings: "https://app.example.com/dashboard/settings",
      },
    );
    expect(email.subject).toMatch(/^Needs you: New DM from @riya/);
    expect(email.html).toContain("&lt;blue&gt; mug &amp; saucer");
    expect(email.html).not.toContain("<blue>");
    for (const [label, action] of [
      ["Approve", "approve"],
      ["Edit", "edit"],
      ["Reject", "reject"],
    ]) {
      const url = `https://app.example.com/review/abc?do=${action}`;
      expect(email.html).toContain(`href="${url}"`);
      expect(email.text).toContain(`${label}: ${url}`);
    }
  });

  it("points a test email's buttons at the inbox", () => {
    const email = renderDraftEmail(notice(), {
      review: null,
      inbox: "https://app.example.com/dashboard/inbox",
      settings: "https://app.example.com/dashboard/settings",
    });
    expect(email.html).not.toContain("/review/");
    expect(email.text).toContain(
      "Approve: https://app.example.com/dashboard/inbox",
    );
    expect(email.text).toContain("This is a test");
  });

  it("lists what waited through quiet hours in one email", () => {
    const email = renderSummaryEmail(
      [
        { notice: notice(), review: "https://app.example.com/review/one" },
        {
          notice: notice({ customer: "@sam", needsHuman: true }),
          review: "https://app.example.com/review/two",
        },
      ],
      12,
      {
        inbox: "https://app.example.com/dashboard/inbox",
        settings: "https://app.example.com/dashboard/settings",
      },
    );
    expect(email.subject).toBe("12 replies are waiting for you");
    expect(email.text).toContain("Needs you: New DM from @sam");
    expect(email.text).toContain("Review: https://app.example.com/review/one");
    expect(email.text).toContain("And 10 more in your inbox.");
    expect(email.html).toContain("https://app.example.com/review/two");
    expect(email.html).not.toContain("<blue>");
  });

  it("tells the owner about a problem in plain words", () => {
    const email = renderOwnerProblemEmail(PROBLEMS.send_failed.owner!, {
      action: "https://app.example.com/dashboard/inbox",
      settings: "https://app.example.com/dashboard/settings",
    });
    expect(email.subject).toBe("An approved reply wasn't sent");
    expect(email.text).toContain(
      "Open the inbox: https://app.example.com/dashboard/inbox",
    );
    expect(email.text).not.toMatch(/error/i);
    expect(email.html).toContain("Notification settings");
  });

  it("keeps technical problems away from owners", () => {
    expect(PROBLEMS.indexing_failed.owner).toBeNull();
  });

  it("tells the admin which account failed and why, escaped", () => {
    const email = renderAdminProblemEmail("indexing_failed", {
      account: "client@example.com",
      error: "Bad <token>",
    });
    expect(email.subject).toBe(
      "[Admin] Indexing knowledge failed: client@example.com",
    );
    expect(email.text).toContain("Error: Bad <token>");
    expect(email.html).toContain("Bad &lt;token&gt;");
    expect(email.html).not.toContain("Notification settings");
  });

  it("only accepts the email's own actions from the link", () => {
    expect(parseReviewAction("approve")).toBe("approve");
    expect(parseReviewAction("send")).toBeNull();
    expect(parseReviewAction(["approve"])).toBeNull();
    expect(parseReviewAction(undefined)).toBeNull();
  });

  it("sends through Resend once per draft, and says which failures to retry", async () => {
    const fetchImpl = vi.fn(async () => Response.json({ id: "email_1" }));
    await sendEmail(
      "re_key",
      {
        from: "a@b.c",
        to: "owner@example.com",
        subject: "s",
        html: "h",
        text: "t",
        idempotencyKey: "draft-1",
      },
      fetchImpl as unknown as typeof fetch,
    );
    const [, init] = fetchImpl.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect((init.headers as Record<string, string>)["Idempotency-Key"]).toBe(
      "draft-1",
    );

    const failing = vi.fn(async () =>
      Response.json({ message: "Invalid `to` field" }, { status: 422 }),
    );
    const error = await sendEmail(
      "re_key",
      { from: "a@b.c", to: "x", subject: "s", html: "h", text: "t" },
      failing as unknown as typeof fetch,
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(EmailError);
    expect((error as EmailError).retryable).toBe(false);
    expect(new EmailError("busy", 429).retryable).toBe(true);
  });
});

describe("makeDecision", () => {
  async function setup(status = "pending") {
    const { createFakeDb } = await import("./helpers/fake-db");
    const db = createFakeDb({
      drafts: [
        {
          id: DRAFT_ID,
          user_id: "user-1",
          text: "Yes, it's in stock.",
          reply_type: "dm",
          status,
        },
      ],
      audit_log: [],
    });
    const queueSend = vi.fn(async () => true);
    return { db, queueSend, deps: { db, queueSend } };
  }

  it("approves the AI's text as it is and queues the send", async () => {
    const { db, deps, queueSend } = await setup();
    const outcome = await makeDecision(deps, {
      draftId: DRAFT_ID,
      userId: "user-1",
      actorId: "user-1",
      via: "email",
      decision: { kind: "approve" },
    });
    expect(outcome).toEqual({ ok: true, status: "approved", queued: true });
    expect(db.tables.drafts[0]).toMatchObject({
      status: "approved",
      edited_text: null,
      decided_via: "email",
    });
    expect(queueSend).toHaveBeenCalledWith(DRAFT_ID);
  });

  it("saves an edit as the owner's version", async () => {
    const { db, deps } = await setup();
    const outcome = await makeDecision(deps, {
      draftId: DRAFT_ID,
      userId: "user-1",
      actorId: "user-1",
      via: "dashboard",
      decision: { kind: "approve", text: "  Yes! Shall I send the link?  " },
    });
    expect(outcome).toMatchObject({ ok: true, status: "edited" });
    expect(db.tables.drafts[0].edited_text).toBe("Yes! Shall I send the link?");
  });

  it("refuses empty or too-long text, another user's draft, and decided drafts", async () => {
    const { deps, queueSend } = await setup();
    const base = {
      draftId: DRAFT_ID,
      userId: "user-1",
      actorId: "user-1",
      via: "email" as const,
    };
    expect(
      await makeDecision(deps, {
        ...base,
        decision: { kind: "approve", text: "  " },
      }),
    ).toMatchObject({ ok: false, reason: "empty" });
    expect(
      await makeDecision(deps, {
        ...base,
        decision: { kind: "approve", text: "😀".repeat(300) },
      }),
    ).toMatchObject({ ok: false, reason: "too_long" });
    expect(
      await makeDecision(deps, {
        ...base,
        userId: "user-2",
        decision: { kind: "reject" },
      }),
    ).toMatchObject({ ok: false, reason: "not_found" });
    expect(queueSend).not.toHaveBeenCalled();

    const sent = await setup("sent");
    expect(
      await makeDecision(sent.deps, { ...base, decision: { kind: "reject" } }),
    ).toEqual({
      ok: false,
      reason: "already_handled",
      message: "This reply was already sent.",
    });
  });
});
