import http from "node:http";

type Answer = {
  reply: string;
  intent: string;
  confidence: number;
  needsHuman: boolean;
  reason: string;
  language: string;
};

const ANSWERS: [pattern: RegExp, answer: Answer][] = [
  [
    /refund|money back/i,
    {
      reply: "I'm sorry about that. Could you send us a photo?",
      intent: "complaint",
      confidence: 0.6,
      needsHuman: true,
      reason: "The customer wants a refund.",
      language: "en",
    },
  ],
  [
    /price|how much/i,
    {
      reply: "Hi! The blue mug is ₹349. Shall I share the order link?",
      intent: "price_question",
      confidence: 0.96,
      needsHuman: false,
      reason: "Asks for the price of the blue mug.",
      language: "en",
    },
  ],
];
const OTHERWISE: Answer = {
  reply: "Thanks for your message! Let me check and get back to you.",
  intent: "other",
  confidence: 0.5,
  needsHuman: true,
  reason: "This isn't in the knowledge base.",
  language: "en",
};

export function startGemini(port: number) {
  // What the app last asked, so tests can check what the AI was told.
  let lastPrompt = "";

  const server = http.createServer(async (request, response) => {
    if (request.method === "GET" && request.url === "/last-prompt") {
      response.setHeader("content-type", "text/plain; charset=utf-8");
      return response.end(lastPrompt);
    }

    let body = "";
    for await (const chunk of request) body += chunk;
    const data = JSON.parse(body || "{}");

    if (request.url?.includes(":batchEmbedContents")) {
      const embeddings = (data.requests as unknown[]).map((_, i) => ({
        values: Array.from({ length: 768 }, (_, n) => (n === i % 768 ? 1 : 0)),
      }));
      response.setHeader("content-type", "application/json");
      return response.end(JSON.stringify({ embeddings }));
    }
    if (request.url?.includes(":embedContent")) {
      const values = Array.from({ length: 768 }, (_, n) => (n === 0 ? 1 : 0));
      response.setHeader("content-type", "application/json");
      return response.end(JSON.stringify({ embedding: { values } }));
    }

    // Answers the new message only, not the conversation before it.
    const prompt: string = data.contents.at(-1).parts.at(-1).text;
    lastPrompt = prompt;
    const latest =
      prompt.match(/<customer_message>([\s\S]*)<\/customer_message>/)?.[1] ??
      prompt.slice(-400);
    const answer = JSON.stringify(
      ANSWERS.find(([pattern]) => pattern.test(latest))?.[1] ?? OTHERWISE,
    );
    const third = Math.ceil(answer.length / 3);
    response.setHeader("content-type", "text/event-stream");
    for (let i = 0; i < 3; i++) {
      response.write(
        `data: ${JSON.stringify({
          candidates: [
            {
              content: {
                role: "model",
                parts: [{ text: answer.slice(i * third, (i + 1) * third) }],
              },
              index: 0,
              ...(i === 2 && { finishReason: "STOP" }),
            },
          ],
          usageMetadata: {
            promptTokenCount: 100,
            candidatesTokenCount: 50,
            totalTokenCount: 150,
          },
        })}\n\n`,
      );
    }
    response.end();
  });
  return new Promise<http.Server>((resolve) =>
    server.listen(port, "127.0.0.1", () => resolve(server)),
  );
}
