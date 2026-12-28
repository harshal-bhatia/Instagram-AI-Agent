import { z } from "zod";

export const INTENTS = [
  "price_question",
  "availability",
  "product_info",
  "order_status",
  "shipping",
  "complaint",
  "refund_request",
  "compliment",
  "greeting",
  "collaboration",
  "spam",
  "other",
] as const;

export type Intent = (typeof INTENTS)[number];

export const ALWAYS_HUMAN_INTENTS: readonly Intent[] = [
  "complaint",
  "refund_request",
  "collaboration",
];

export const draftOutputSchema = z.object({
  reply: z
    .string()
    .describe(
      "The reply to send, written as the brand. Empty string only when intent is spam.",
    ),
  intent: z.enum(INTENTS).describe("What the customer wants."),
  confidence: z
    .number()
    .min(0)
    .max(1)
    .describe(
      "How sure you are that the reply is correct and complete, from 0 to 1.",
    ),
  needsHuman: z
    .boolean()
    .describe(
      "True if a person should handle this: complaints, refunds, anything not covered by the brand facts, or anything you are unsure about.",
    ),
  reason: z
    .string()
    .describe(
      "One short sentence for the business owner explaining the intent and, if needsHuman is true, why.",
    ),
  language: z
    .string()
    .describe(
      'The customer\'s language as a short tag, e.g. "en", "hi", or "hi-Latn" for Hinglish.',
    ),
});

export type DraftOutput = z.infer<typeof draftOutputSchema>;
