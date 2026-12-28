import { ALWAYS_HUMAN_INTENTS, type DraftOutput, type Intent } from "./schema";

const MAX_LENGTH = { dm: 1000, comment: 300 } as const;
const MIN_CONFIDENCE = 0.6;

export type GuardrailInput = {
  output: DraftOutput;
  channel: "dm" | "comment";
  knowledgeText: string;
  blockedWords: string[];
};

export type GuardrailResult =
  | { action: "ignore"; reason: string }
  | {
      action: "draft";
      reply: string;
      intent: Intent;
      confidence: number;
      needsHuman: boolean;
      reasons: string[];
    };

// "₹1,499", "Rs. 1499", "INR 1499", "$20", "1499 rs", "1,499/-"
const PRICE_PATTERN =
  /(?:₹|rs\.?|inr|\$|usd|€|£)\s?\d[\d,]*(?:\.\d+)?|\d[\d,]*(?:\.\d+)?\s?(?:₹|rs\.?|inr|rupees?|\/-)/gi;

function normalizeAmount(raw: string) {
  // Take only the number: the dot in "Rs. 899" must not become ".899".
  const number = raw.match(/\d[\d,]*(?:\.\d+)?/)?.[0] ?? "";
  return number.replace(/,/g, "").replace(/\.0+$/, "");
}

export function extractPrices(text: string): string[] {
  return [...text.matchAll(PRICE_PATTERN)]
    .map((match) => normalizeAmount(match[0]))
    .filter((digits) => digits.length > 0);
}

function extractNumbers(text: string): Set<string> {
  return new Set(
    [...text.matchAll(/\d[\d,]*(?:\.\d+)?/g)].map((m) => normalizeAmount(m[0])),
  );
}

export function applyGuardrails({
  output,
  channel,
  knowledgeText,
  blockedWords,
}: GuardrailInput): GuardrailResult {
  if (output.intent === "spam") {
    return { action: "ignore", reason: output.reason || "Looks like spam." };
  }

  const reasons = output.reason ? [output.reason] : [];
  let needsHuman = output.needsHuman;
  let reply = output.reply.trim();

  if (ALWAYS_HUMAN_INTENTS.includes(output.intent)) {
    needsHuman = true;
  }

  if (output.confidence < MIN_CONFIDENCE && !needsHuman) {
    needsHuman = true;
    reasons.push("The AI wasn't confident about this reply.");
  }

  if (reply.length === 0) {
    needsHuman = true;
    reasons.push("The AI didn't write a reply.");
  }

  const knownAmounts = extractNumbers(knowledgeText);
  const invented = extractPrices(reply).filter((p) => !knownAmounts.has(p));
  if (invented.length > 0) {
    needsHuman = true;
    reasons.push(
      `The reply mentions a price that isn't in your knowledge base (${invented.join(", ")}).`,
    );
  }

  const lowerReply = reply.toLowerCase();
  const usedBlocked = blockedWords.filter(
    (word) => word.trim() && lowerReply.includes(word.trim().toLowerCase()),
  );
  if (usedBlocked.length > 0) {
    needsHuman = true;
    reasons.push(`The reply uses blocked words: ${usedBlocked.join(", ")}.`);
  }

  const max = MAX_LENGTH[channel];
  if (new TextEncoder().encode(reply).length > max) {
    needsHuman = true;
    reasons.push(
      `The reply is longer than ${max} characters, so it was shortened.`,
    );
    reply = truncateToBytes(reply, max);
  }

  return {
    action: "draft",
    reply,
    intent: output.intent,
    confidence: output.confidence,
    needsHuman,
    reasons,
  };
}

function truncateToBytes(text: string, maxBytes: number) {
  const encoder = new TextEncoder();
  let result = "";
  for (const char of text) {
    if (encoder.encode(`${result}${char}…`).length > maxBytes) break;
    result += char;
  }
  return `${result}…`;
}
