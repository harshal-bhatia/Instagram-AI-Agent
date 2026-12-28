import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

import { createGoogle } from "@ai-sdk/google";
import { afterAll, describe, expect, it } from "vitest";

import { chunkDocument } from "@/server/knowledge/chunk";
import {
  embedDocuments,
  embeddingText,
  embedQuery,
} from "@/server/knowledge/embeddings";

import {
  CARE_GUIDE_FILE,
  careGuide,
  catalogue,
  documentCases,
  keywordCases,
  meaningCases,
  offTopicMessages,
  type SearchCase,
} from "./catalogue";
import { openSearchShop, positionOf, type ShopEntry } from "./search-shop";

const apiKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
const modelId = process.env.GEMINI_EMBEDDING_MODEL || "gemini-embedding-001";

const CACHE = "node_modules/.cache/insta-reply-agent/vectors.json";
let cache: Record<string, number[]> = {};
try {
  cache = JSON.parse(readFileSync(CACHE, "utf8"));
} catch {
  // Nothing saved yet.
}
const keyOf = (use: string, text: string) =>
  createHash("sha256").update(`${modelId}\n${use}\n${text}`).digest("hex");
function save() {
  mkdirSync(CACHE.slice(0, CACHE.lastIndexOf("/")), { recursive: true });
  writeFileSync(CACHE, JSON.stringify(cache));
}

const guideEntries: ShopEntry[] = chunkDocument([careGuide]).map((chunk) => ({
  kind: "policy",
  title: `${CARE_GUIDE_FILE} › ${chunk.heading}`,
  content: chunk.content,
}));
const entries: ShopEntry[] = [...catalogue, ...guideEntries];

function cosine(a: number[], b: number[]) {
  let dot = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!;
    aa += a[i]! * a[i]!;
    bb += b[i]! * b[i]!;
  }
  return dot / Math.sqrt(aa * bb);
}
const round = (n: number) => Math.round(n * 1000) / 1000;

describe.skipIf(!apiKey)(`search eval (${modelId})`, () => {
  let shop: Awaited<ReturnType<typeof openSearchShop>> | undefined;
  afterAll(() => shop?.close());

  it("finds what the customer asks about", async () => {
    const model = createGoogle({ apiKey }).embedding(modelId);

    const texts = entries.map(embeddingText);
    const missing = texts.filter((text) => !cache[keyOf("entry", text)]);
    // In parts that fit the free tier's 100 texts a minute.
    for (let i = 0; i < missing.length; i += 50) {
      if (i > 0) await new Promise((r) => setTimeout(r, 61_000));
      const part = missing.slice(i, i + 50);
      const vectors = await embedDocuments(model, part);
      part.forEach((text, n) => (cache[keyOf("entry", text)] = vectors[n]!));
      save();
    }
    const entryVectors = texts.map((text) => cache[keyOf("entry", text)]!);
    shop = await openSearchShop(entryVectors, entries);

    // The vector of the text the search actually used.
    let lastVector: number[] = [];
    const embed = async (text: string) => {
      const key = keyOf("question", text);
      if (!cache[key]) {
        await new Promise((r) => setTimeout(r, 1_000));
        cache[key] = await embedQuery(model, text);
        save();
      }
      lastVector = cache[key];
      return cache[key];
    };
    const similarities = () =>
      entryVectors.map((vector) => cosine(lastVector, vector));

    const cases: (SearchCase & { group: string })[] = [
      ...keywordCases.map((c) => ({ ...c, group: "words" })),
      ...meaningCases.map((c) => ({ ...c, group: "meaning" })),
      ...documentCases.map((c) => ({ ...c, group: "document" })),
    ];
    type Result = {
      group: string;
      message: string;
      how: string | null;
      position: number;
      first: string | undefined;
      sent: number;
      top: number;
      answer: number;
      sims: number[];
    };
    const results: Result[] = [];
    for (const c of cases) {
      const { found, how } = await shop.search(c, embed);
      const sims = similarities();
      const top = Math.max(...sims);
      const right = Math.max(
        ...sims.filter((_, i) => c.expected.test(entries[i]!.title)),
      );
      results.push({
        group: c.group,
        message: c.message,
        how,
        position: positionOf(found, c),
        first: found[0],
        sent: found.length,
        top: round(top),
        answer: round(right),
        sims,
      });
    }

    const offTopic: {
      message: string;
      sent: number;
      first: string | undefined;
      top: number;
      sims: number[];
    }[] = [];
    for (const message of offTopicMessages) {
      const { found } = await shop.search({ message, expected: /^$/ }, embed);
      const sims = similarities();
      offTopic.push({
        message,
        sent: found.length,
        first: found[0],
        top: round(Math.max(...sims)),
        sims,
      });
    }

    const withoutSims = <T extends { sims: number[] }>(rows: T[]) =>
      rows.map((row) =>
        Object.fromEntries(
          Object.entries(row).filter(([key]) => key !== "sims"),
        ),
      );
    console.table(withoutSims(results));
    console.table(withoutSims(offTopic));

    const count = (sims: number[], floor: number) =>
      sims.filter((s) => s >= floor).length;
    const average = (ns: number[]) =>
      round(ns.reduce((a, b) => a + b, 0) / ns.length);
    const floors = Array.from({ length: 13 }, (_, i) => 0.5 + i * 0.025);
    console.table(
      floors.map((floor) => ({
        "cut-off": floor,
        "answers kept": `${results.filter((r) => r.answer >= floor).length}/${results.length}`,
        "off-topic sending nothing": `${offTopic.filter((o) => o.top < floor).length}/${offTopic.length}`,
        "entries passing (avg)": average(
          results.map((r) => Math.min(count(r.sims, floor), 12)),
        ),
      })),
    );
    const margins = [0.02, 0.04, 0.06, 0.08, 0.1, 0.15];
    console.table(
      margins.map((margin) => ({
        "within of the best": margin,
        "answers kept": `${results.filter((r) => r.answer >= r.top - margin).length}/${results.length}`,
        "entries passing (avg)": average(
          results.map((r) => Math.min(count(r.sims, r.top - margin), 12)),
        ),
      })),
    );

    const found = results.filter((r) => r.position > 0).length;
    console.log(`${found}/${results.length} found`);
    console.log(
      `Entries sent per question, after the cut-off: ${average(results.map((r) => r.sent))}`,
    );
    expect(results.filter((r) => r.how !== "hybrid")).toEqual([]);
    expect(found / results.length).toBeGreaterThanOrEqual(0.9);
    // A message about nothing in the shop sends no knowledge at all.
    expect(offTopic.filter((o) => o.sent > 0)).toEqual([]);
  });
});
