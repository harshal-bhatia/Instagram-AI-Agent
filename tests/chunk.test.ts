import { describe, expect, it } from "vitest";

import {
  CHUNK_MAX_CHARS,
  chunkDocument,
  isHeading,
  joinChunks,
} from "@/server/knowledge/chunk";

const words = (s: string) => s.split(/\s+/).filter(Boolean);

describe("isHeading", () => {
  it.each([
    "RETURNS",
    "Returns and Exchanges",
    "2. Shipping",
    "1.3 Damaged items",
    "Delivery times:",
    "Blue Pottery Mug",
  ])("treats %j as a heading", (line) => {
    expect(isHeading(line)).toBe(true);
  });

  it.each([
    "We ship across India in four to six days.",
    "free exchanges within 7 days",
    "Price: ₹1,499",
    "हम पूरे भारत में भेजते हैं",
    "a",
    "This Line Has Far Too Many Words In It To Be A Real Heading Here",
  ])("treats %j as text", (line) => {
    expect(isHeading(line)).toBe(false);
  });
});

describe("chunkDocument", () => {
  it("keeps a short document whole", () => {
    const chunks = chunkDocument(["Returns\nFree exchanges within 7 days."]);
    expect(chunks).toEqual([
      {
        heading: "Returns",
        content: "Returns\nFree exchanges within 7 days.",
        page: 1,
        overlap: 0,
      },
    ]);
  });

  it("returns nothing for a document without text", () => {
    expect(chunkDocument(["  ", "\n\n"])).toEqual([]);
  });

  it("starts a new section at each heading once a chunk has some text", () => {
    const para = (topic: string) => `All about ${topic}. `.repeat(60).trim();
    const chunks = chunkDocument([
      `RETURNS\n${para("returns")}\n\nSHIPPING\n${para("shipping")}`,
    ]);
    expect(chunks.map((c) => c.heading)).toEqual(["RETURNS", "SHIPPING"]);
    expect(chunks[1]!.content.startsWith("SHIPPING")).toBe(true);
    // A new section doesn't repeat the previous one.
    expect(chunks[1]!.overlap).toBe(0);
  });

  it("names the first section by its own heading, not the document's title", () => {
    const para = (topic: string) => `All about ${topic}. `.repeat(60).trim();
    const chunks = chunkDocument([
      `CARE GUIDE\n\nFOOD SAFETY\n${para("glazes")}\n\nWASHING\n${para("soap")}`,
    ]);
    expect(chunks.map((c) => c.heading)).toEqual(["FOOD SAFETY", "WASHING"]);
    // The title stays in the text.
    expect(chunks[0]!.content.startsWith("CARE GUIDE")).toBe(true);
  });

  it("splits a long section with overlap, and joins back to the original", () => {
    const sentences = Array.from(
      { length: 120 },
      (_, i) => `Fact number ${i + 1} is here.`,
    );
    const text = [0, 1, 2, 3, 4, 5]
      .map((p) => sentences.slice(p * 20, p * 20 + 20).join(" "))
      .join("\n\n");
    const chunks = chunkDocument([text]);

    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.content.length).toBeLessThanOrEqual(CHUNK_MAX_CHARS);
    }
    // Each continuing chunk starts with the end of the previous one.
    for (let i = 1; i < chunks.length; i++) {
      const repeated = chunks[i]!.content.slice(0, chunks[i]!.overlap).trim();
      expect(repeated.length).toBeGreaterThan(0);
      expect(chunks[i - 1]!.content.endsWith(repeated)).toBe(true);
    }
    expect(joinChunks(chunks)).toBe(text);
  });

  it("cuts a paragraph with no full stops at spaces", () => {
    const text = "item ".repeat(1000).trim();
    const chunks = chunkDocument([text]);
    expect(chunks.length).toBeGreaterThan(2);
    expect(chunks.every((c) => c.content.length <= CHUNK_MAX_CHARS)).toBe(true);
    const kept = chunks.flatMap((c) => words(c.content.slice(c.overlap)));
    expect(kept).toHaveLength(1000);
  });

  it("records the page each section starts on", () => {
    const page = (n: number) => `Page ${n} text goes on. `.repeat(50).trim();
    const chunks = chunkDocument([page(1), page(2), page(3)]);
    expect(chunks[0]!.page).toBe(1);
    expect(chunks.at(-1)!.page).toBe(3);
    expect(chunks.map((c) => c.page)).toEqual(
      [...chunks.map((c) => c.page)].sort(),
    );
  });

  it("splits Hindi text at the danda", () => {
    const text = "यह एक वाक्य है। ".repeat(200).trim();
    const chunks = chunkDocument([text]);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks[0]!.content.endsWith("।")).toBe(true);
  });
});
