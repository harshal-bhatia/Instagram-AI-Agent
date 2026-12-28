const INTENTS: Record<string, { one: string; many: string }> = {
  price_question: { one: "Price question", many: "Price questions" },
  availability: { one: "Availability", many: "Stock and availability" },
  product_info: { one: "Product info", many: "Product details" },
  order_status: { one: "Order status", many: "Order status" },
  shipping: { one: "Shipping", many: "Shipping and delivery" },
  complaint: { one: "Complaint", many: "Complaints" },
  refund_request: { one: "Refund request", many: "Refund requests" },
  compliment: { one: "Compliment", many: "Compliments" },
  greeting: { one: "Greeting", many: "Greetings" },
  collaboration: { one: "Collaboration", many: "Collaboration requests" },
  spam: { one: "Spam", many: "Spam" },
  other: { one: "Other", many: "Something else" },
};

export const intentLabel = (intent: string) => INTENTS[intent]?.one ?? "Other";

export const intentsLabel = (intent: string) =>
  INTENTS[intent]?.many ?? "Something else";
