import { APICallError, simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";

import { sampleContext } from "../evals/sample-shop";
import {
  generateDraft,
  isDailyQuotaError,
  streamDraft,
} from "@/server/ai/drafter";

function mockModel(text: string) {
  return new MockLanguageModelV4({
    doGenerate: {
      content: [{ type: "text", text }],
      finishReason: { unified: "stop", raw: "STOP" },
      usage: {
        inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: 10, text: 10, reasoning: 0 },
      },
      warnings: [],
    },
  });
}

const goodAnswer = {
  reply: "Hi! The indigo kurta is ₹1,499 and in stock in all sizes.",
  intent: "price_question",
  confidence: 0.92,
  needsHuman: false,
  reason: "Asked for the price.",
  language: "en",
};

describe("generateDraft", () => {
  it("returns the model's structured answer", async () => {
    const model = mockModel(JSON.stringify(goodAnswer));
    await expect(
      generateDraft(model, sampleContext("price?")),
    ).resolves.toEqual(goodAnswer);
  });

  it("sends the system prompt, the brand facts and a JSON schema", async () => {
    const model = mockModel(JSON.stringify(goodAnswer));
    await generateDraft(model, sampleContext("indigo kurta kitne ka hai?"));

    const [call] = model.doGenerateCalls;
    expect(call.responseFormat).toMatchObject({ type: "json" });
    const [system, user] = call.prompt;
    expect(system).toMatchObject({ role: "system" });
    expect(JSON.stringify(user)).toContain("indigo kurta kitne ka hai?");
    expect(JSON.stringify(user)).toContain("<brand_facts>");
    expect(call.temperature).toBe(0.4);
  });

  it("rejects an answer that doesn't match the schema", async () => {
    const model = mockModel(
      JSON.stringify({ ...goodAnswer, intent: "gossip" }),
    );
    await expect(generateDraft(model, sampleContext("hi"))).rejects.toThrow();
  });

  it("rejects an answer that isn't JSON", async () => {
    const model = mockModel("Sure! Here's a reply: hello");
    await expect(generateDraft(model, sampleContext("hi"))).rejects.toThrow();
  });
});

function streamingModel(text: string, size = 8) {
  const pieces: string[] = [];
  for (let i = 0; i < text.length; i += size)
    pieces.push(text.slice(i, i + size));
  return new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks: [
          { type: "text-start" as const, id: "t1" },
          ...pieces.map((delta) => ({
            type: "text-delta" as const,
            id: "t1",
            delta,
          })),
          { type: "text-end" as const, id: "t1" },
          {
            type: "finish" as const,
            finishReason: { unified: "stop" as const, raw: "STOP" },
            usage: {
              inputTokens: {
                total: 10,
                noCache: 10,
                cacheRead: 0,
                cacheWrite: 0,
              },
              outputTokens: { total: 10, text: 10, reasoning: 0 },
            },
          },
        ],
      }),
    }),
  });
}

describe("streamDraft", () => {
  it("reports the reply as it grows, then returns the full answer", async () => {
    const seen: string[] = [];
    const output = await streamDraft(
      streamingModel(JSON.stringify(goodAnswer)),
      sampleContext("price?"),
      { onReply: (reply) => seen.push(reply) },
    );

    expect(output).toEqual(goodAnswer);
    expect(seen.length).toBeGreaterThan(3);
    expect(seen.at(-1)).toBe(goodAnswer.reply);
    // Each update is the whole reply so far, never just the newest piece.
    for (let i = 1; i < seen.length; i++) {
      expect(seen[i].startsWith(seen[i - 1])).toBe(true);
    }
  });

  it("sends the same prompt and settings as generateDraft", async () => {
    const model = streamingModel(JSON.stringify(goodAnswer));
    await streamDraft(model, sampleContext("indigo kurta kitne ka hai?"));

    const [call] = model.doStreamCalls;
    expect(call.responseFormat).toMatchObject({ type: "json" });
    expect(JSON.stringify(call.prompt)).toContain("indigo kurta kitne ka hai?");
    expect(call.temperature).toBe(0.4);
  });

  it("throws Gemini's own error, so rate limits are still recognised", async () => {
    const rateLimit = new APICallError({
      message: "Resource exhausted",
      url: "https://example.test",
      requestBodyValues: {},
      statusCode: 429,
      responseBody: '{"quotaId":"GenerateRequestsPerMinute"}',
      isRetryable: true,
    });
    const model = new MockLanguageModelV4({
      doStream: async () => {
        throw rateLimit;
      },
    });

    const error = await streamDraft(model, sampleContext("hi")).catch(
      (e: unknown) => e,
    );
    expect(APICallError.isInstance(error)).toBe(true);
    expect((error as APICallError).statusCode).toBe(429);
  });

  it("rejects an answer that doesn't match the schema", async () => {
    const model = streamingModel(
      JSON.stringify({ ...goodAnswer, intent: "gossip" }),
    );
    await expect(streamDraft(model, sampleContext("hi"))).rejects.toThrow();
  });
});

describe("isDailyQuotaError", () => {
  it("spots Gemini's daily quota in the error body", () => {
    const body = JSON.stringify({
      error: {
        code: 429,
        status: "RESOURCE_EXHAUSTED",
        details: [
          {
            violations: [
              { quotaId: "GenerateRequestsPerDayPerProjectPerModel-FreeTier" },
            ],
          },
        ],
      },
    });
    expect(
      isDailyQuotaError({ message: "Quota exceeded", responseBody: body }),
    ).toBe(true);
  });

  it("treats the per-minute quota as retryable", () => {
    const body =
      '{"quotaId":"GenerateRequestsPerMinutePerProjectPerModel-FreeTier"}';
    expect(
      isDailyQuotaError({ message: "Quota exceeded", responseBody: body }),
    ).toBe(false);
  });
});
