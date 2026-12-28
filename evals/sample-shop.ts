import type { DraftContext } from "@/server/ai/prompt";

export const sampleShop: Omit<DraftContext, "channel" | "message"> = {
  customerUsername: "priya.k",
  brand: {
    name: "Kesar Studio",
    about:
      "Handmade cotton kurtas and dupattas from Jaipur. Ships across India.",
    tone: "friendly",
    replyLanguage: "match_customer",
  },
  knowledge: [
    {
      kind: "product",
      title: "Indigo block-print kurta",
      content: "100% cotton, sizes S to XXL. In stock.",
      price: "₹1,499",
    },
    {
      kind: "product",
      title: "Mustard mulmul dupatta",
      content: "Soft mulmul, 2.25 m long. Out of stock, restocking next week.",
      price: "899",
    },
    {
      kind: "faq",
      title: "How long does delivery take?",
      content: "4 to 6 working days across India. Free shipping above ₹999.",
    },
    {
      kind: "faq",
      title: "Do you offer cash on delivery?",
      content: "Yes, COD is available on orders under ₹3,000.",
    },
    {
      kind: "policy",
      title: "Returns",
      content:
        "Exchanges within 7 days of delivery if unworn with tags. No cash refunds.",
    },
  ],
  history: [],
  blockedWords: ["cheap"],
};

export function sampleContext(
  message: string,
  channel: DraftContext["channel"] = "dm",
): DraftContext {
  return { ...sampleShop, channel, message };
}
