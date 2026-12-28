import { describe, expect, it } from "vitest";

import { applyGuardrails, extractPrices } from "@/server/ai/guardrails";
import type { DraftOutput } from "@/server/ai/schema";

const knowledgeText =
  "Products:\n- Indigo kurta (price: ₹1,499): cotton\n- Dupatta (price: 899): mulmul\nFree shipping above ₹999.";

function output(overrides: Partial<DraftOutput> = {}): DraftOutput {
  return {
    reply: "Hi! The indigo kurta is ₹1,499 and in stock.",
    intent: "price_question",
    confidence: 0.9,
    needsHuman: false,
    reason: "Asked for the kurta price.",
    language: "en",
    ...overrides,
  };
}

function run(
  overrides: Partial<DraftOutput> = {},
  channel: "dm" | "comment" = "dm",
) {
  return applyGuardrails({
    output: output(overrides),
    channel,
    knowledgeText,
    blockedWords: ["cheap", "  "],
  });
}

describe("extractPrices", () => {
  it.each([
    ["It's ₹1,499 only", ["1499"]],
    ["Rs. 1499", ["1499"]],
    ["rs 899", ["899"]],
    ["INR 2,000", ["2000"]],
    ["$20.00", ["20"]],
    ["1499 rupees", ["1499"]],
    ["1,499/-", ["1499"]],
    ["500rs", ["500"]],
  ])("finds the amount in %j", (text, expected) => {
    expect(extractPrices(text)).toEqual(expected);
  });

  it("ignores numbers that aren't prices", () => {
    expect(
      extractPrices("Delivery takes 4 to 6 days, size XL, order #1234"),
    ).toEqual([]);
  });
});

describe("applyGuardrails", () => {
  it("passes a good draft through untouched", () => {
    expect(run()).toEqual({
      action: "draft",
      reply: "Hi! The indigo kurta is ₹1,499 and in stock.",
      intent: "price_question",
      confidence: 0.9,
      needsHuman: false,
      reasons: ["Asked for the kurta price."],
    });
  });

  it("ignores spam instead of drafting", () => {
    expect(run({ intent: "spam", reply: "", reason: "Follower bot." })).toEqual(
      {
        action: "ignore",
        reason: "Follower bot.",
      },
    );
  });

  it.each(["complaint", "refund_request", "collaboration"] as const)(
    "always sends %s to a human, even when the AI is sure",
    (intent) => {
      const result = run({ intent, reply: "Sorry! We'll look into it." });
      expect(result).toMatchObject({ action: "draft", needsHuman: true });
    },
  );

  it("flags low confidence", () => {
    const result = run({ confidence: 0.4 });
    expect(result).toMatchObject({ needsHuman: true });
    expect(result.action === "draft" && result.reasons).toContain(
      "The AI wasn't confident about this reply.",
    );
  });

  it("keeps the AI's own needsHuman flag", () => {
    expect(run({ needsHuman: true })).toMatchObject({ needsHuman: true });
  });

  it("flags an empty reply", () => {
    expect(run({ reply: "   " })).toMatchObject({
      needsHuman: true,
      reply: "",
    });
  });

  it("accepts a price written differently from the brand facts", () => {
    // The facts say "899" without a currency; the reply adds one.
    expect(run({ reply: "The dupatta is Rs. 899." })).toMatchObject({
      needsHuman: false,
    });
  });

  it("flags a price that isn't in the brand facts", () => {
    const result = run({ reply: "The kurta is on sale for ₹999 today!" });
    // ₹999 appears in the facts (shipping threshold), so it's allowed...
    expect(result).toMatchObject({ needsHuman: false });

    const invented = run({ reply: "The kurta is ₹1,199 today!" });
    expect(invented).toMatchObject({ needsHuman: true });
    expect(invented.action === "draft" && invented.reasons.join(" ")).toContain(
      "1199",
    );
  });

  it("flags blocked words, ignoring case and blank entries", () => {
    const result = run({ reply: "Our kurtas are never CHEAP quality." });
    expect(result).toMatchObject({ needsHuman: true });
    expect(result.action === "draft" && result.reasons.at(-1)).toBe(
      "The reply uses blocked words: cheap.",
    );
  });

  it("shortens a comment reply that's too long and flags it", () => {
    const result = run({ reply: "a".repeat(400) }, "comment");
    expect(result).toMatchObject({ needsHuman: true });
    if (result.action !== "draft") throw new Error("expected a draft");
    expect(new TextEncoder().encode(result.reply).length).toBeLessThanOrEqual(
      300,
    );
    expect(result.reply.endsWith("…")).toBe(true);
  });

  it("measures length in bytes, not characters", () => {
    const result = run({ reply: "क".repeat(400) }, "dm");
    if (result.action !== "draft") throw new Error("expected a draft");
    expect(result.needsHuman).toBe(true);
    expect(new TextEncoder().encode(result.reply).length).toBeLessThanOrEqual(
      1000,
    );
  });
});
