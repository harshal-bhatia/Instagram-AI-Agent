import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  ImportError,
  parseKnowledgeFile,
  type ImportKind,
} from "@/server/knowledge/import";

const samples = join(__dirname, "..", "samples", "test-business");
const sample = (name: string) =>
  new Uint8Array(readFileSync(join(samples, name)));
const text = (s: string) => new TextEncoder().encode(s);

function parse(kind: ImportKind, fileName: string, bytes: Uint8Array) {
  return parseKnowledgeFile({ kind, fileName, bytes });
}

describe("spreadsheets", () => {
  it("reads one product per row, keeping extra columns", async () => {
    const items = await parse(
      "product",
      "products.xlsx",
      sample("products.xlsx"),
    );
    expect(items).toHaveLength(4);
    expect(items[0]).toEqual({
      kind: "product",
      title: "Kulhad chai set (6 cups)",
      content:
        "Handmade terracotta cups, 120 ml each, food-safe glaze inside. Stock: In stock.",
      price: "549",
      document: false,
    });
    expect(items[3]?.price).toBe("1,899");
  });

  it("reads FAQs from Excel", async () => {
    const items = await parse("faq", "faqs.xlsx", sample("faqs.xlsx"));
    expect(items).toHaveLength(6);
    expect(items[1]).toMatchObject({
      title: "Do you offer cash on delivery?",
      content: "Yes, COD is available on orders up to Rs. 2,500.",
    });
  });

  it("reads CSV with a byte-order mark, quotes and differently named headings", async () => {
    const csv =
      '\uFEFFProduct Name,MRP,Details\r\n"Mug, large",₹799,"350 ml"\r\n,,\r\n';
    const items = await parse("product", "list.csv", text(csv));
    expect(items).toEqual([
      {
        kind: "product",
        title: "Mug, large",
        content: "350 ml",
        price: "₹799",
        document: false,
      },
    ]);
  });

  it("explains the expected headings when they're missing", async () => {
    const promise = parse("faq", "faqs.csv", text("Foo,Bar\nx,y\n"));
    await expect(promise).rejects.toThrow(ImportError);
    await expect(promise).rejects.toThrow("Question, Answer");
  });

  it("skips FAQ rows without an answer", async () => {
    const items = await parse(
      "faq",
      "f.csv",
      text("Question,Answer\nA?,Yes\nB?,\n"),
    );
    expect(items.map((i) => i.title)).toEqual(["A?"]);
  });

  it("rejects a broken spreadsheet with a readable message", async () => {
    await expect(parse("product", "p.xlsx", text("not a zip"))).rejects.toThrow(
      "Couldn't read this spreadsheet",
    );
  });
});

describe("documents", () => {
  it("keeps a PDF's text as one document", async () => {
    const [item, ...rest] = await parse(
      "policy",
      "return-policy.pdf",
      sample("return-policy.pdf"),
    );
    expect(rest).toEqual([]);
    expect(item).toMatchObject({
      kind: "policy",
      title: "return-policy.pdf",
      document: true,
    });
    expect(item?.content).toContain("We do not offer cash refunds.");
    expect(item?.content).toContain("We send a free replacement");
  });

  it("reads a PDF catalogue into the products section, prices included", async () => {
    const [item] = await parse(
      "product",
      "mitti-and-co-catalogue.pdf",
      sample("mitti-and-co-catalogue.pdf"),
    );
    expect(item?.content).toContain("Blue pottery mug - Rs. 699");
  });

  it("tidies whitespace in text files", async () => {
    const [item] = await parse(
      "policy",
      "notes.txt",
      text("Line one   \r\n\r\n\r\n\r\n  Line two\t\tend"),
    );
    expect(item?.content).toBe("Line one\n\nLine two end");
  });

  it("splits a long document into sections that cover all of its text", async () => {
    const sentence = "Exchanges are free within seven days of delivery. ";
    const body = [
      "RETURNS",
      sentence.repeat(40).trim(),
      "",
      "SHIPPING",
      "We ship across India in four to six days. ".repeat(40).trim(),
    ].join("\n");
    const items = await parse("policy", "policies.txt", text(body));

    expect(items.length).toBeGreaterThan(2);
    expect(items[0]).toMatchObject({
      kind: "policy",
      title: "policies.txt › RETURNS",
      document: true,
      chunk: { index: 0, count: items.length, page: 1, overlap: 0 },
    });
    expect(items.at(-1)?.title).toBe("policies.txt › SHIPPING");
    expect(items.every((i) => i.content.length <= 2000)).toBe(true);
    // Every word is kept: the sections add back up to the whole text.
    const words = (s: string) => s.split(/\s+/).filter(Boolean).length;
    const kept = items.reduce(
      (sum, i) => sum + words(i.content.slice(i.chunk!.overlap)),
      0,
    );
    expect(kept).toBe(words(body));
  });

  it("rejects documents that are too long", async () => {
    await expect(
      parse("policy", "big.txt", text("word ".repeat(90_000))),
    ).rejects.toThrow("the limit is 4,00,000");
  });

  it("accepts files up to 10 MB", async () => {
    await expect(
      parse("policy", "huge.txt", new Uint8Array(10 * 1024 * 1024 + 1)),
    ).rejects.toThrow("larger than 10 MB");
  });

  it("rejects empty documents", async () => {
    await expect(parse("policy", "blank.txt", text("   \n  "))).rejects.toThrow(
      "No text found",
    );
  });

  it("rejects a damaged PDF with a readable message", async () => {
    await expect(
      parse("policy", "x.pdf", text("%PDF-1.4 garbage")),
    ).rejects.toThrow("Couldn't read this PDF");
  });
});

describe("file checks", () => {
  it("only accepts the section's file types", async () => {
    await expect(parse("product", "notes.txt", text("hi"))).rejects.toThrow(
      "Use one of these file types: .xlsx, .csv, .pdf.",
    );
    await expect(parse("faq", "photo.jpg", text("hi"))).rejects.toThrow(
      ImportError,
    );
  });

  it("rejects empty files", async () => {
    await expect(parse("faq", "f.csv", new Uint8Array())).rejects.toThrow(
      "The file is empty.",
    );
  });
});
