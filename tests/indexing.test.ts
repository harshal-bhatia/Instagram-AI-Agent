import { MockEmbeddingModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";

import { embeddingText } from "@/server/knowledge/embeddings";
import { embedPendingBatch } from "@/server/knowledge/indexing";

type Update = { values: Record<string, unknown>; filters: [string, unknown][] };

function fakeDb(
  rows: { id: string; title: string; content: string; metadata: unknown }[],
  { savedRows = true } = {},
) {
  const updates: Update[] = [];
  let orFilter = "";
  const from = () => {
    let update: Update | null = null;
    const builder = {
      select: () => builder,
      eq: (column: string, value: unknown) => {
        update?.filters.push([column, value]);
        return builder;
      },
      neq: () => builder,
      or: (filter: string) => {
        orFilter = filter;
        return builder;
      },
      order: () => builder,
      limit: () => builder,
      update: (values: Record<string, unknown>) => {
        update = { values, filters: [] };
        updates.push(update);
        return builder;
      },
      then: (resolve: (value: unknown) => void) =>
        resolve(
          update
            ? { data: savedRows ? [{ id: "x" }] : [], error: null }
            : {
                data: rows.map((r) => ({
                  ...r,
                  updated_at: "2026-12-16T10:00:00Z",
                })),
                error: null,
              },
        ),
    };
    return builder;
  };
  return { db: { from } as never, updates, orFilter: () => orFilter };
}

function mockModel() {
  return new MockEmbeddingModelV4({
    maxEmbeddingsPerCall: 100,
    doEmbed: async ({ values }) => ({
      embeddings: values.map((_, i) => [i, i + 0.5]),
      warnings: [],
    }),
  });
}

describe("embedPendingBatch", () => {
  const rows = [
    {
      id: "a",
      title: "Blue mug",
      content: "350 ml",
      metadata: { price: "₹699" },
    },
    { id: "b", title: "Returns", content: "7 days.", metadata: {} },
  ];

  it("embeds entries as documents and saves each vector with its model", async () => {
    const { db, updates, orFilter } = fakeDb(rows);
    const model = mockModel();
    const result = await embedPendingBatch(db, {
      userId: "u1",
      model,
      modelId: "gemini-embedding-001",
    });

    expect(result).toEqual({ found: 2, saved: 2 });
    expect(orFilter()).toBe(
      "embedding.is.null,embedding_model.neq.gemini-embedding-001",
    );
    const call = model.doEmbedCalls[0]!;
    expect(call.values).toEqual([
      "Blue mug\nPrice: ₹699\n350 ml",
      "Returns\n7 days.",
    ]);
    expect(call.providerOptions).toEqual({
      google: { outputDimensionality: 768, taskType: "RETRIEVAL_DOCUMENT" },
    });
    expect(updates[0]).toEqual({
      values: { embedding: [0, 0.5], embedding_model: "gemini-embedding-001" },
      filters: [
        ["id", "a"],
        // Skips an entry that was edited while it was being embedded.
        ["updated_at", "2026-12-16T10:00:00Z"],
      ],
    });
  });

  it("reports when nothing could be saved, so the job doesn't loop", async () => {
    const { db } = fakeDb(rows, { savedRows: false });
    const result = await embedPendingBatch(db, {
      userId: "u1",
      model: mockModel(),
      modelId: "m",
    });
    expect(result).toEqual({ found: 2, saved: 0 });
  });

  it("does nothing when every entry already has a vector", async () => {
    const { db } = fakeDb([]);
    const model = mockModel();
    expect(
      await embedPendingBatch(db, { userId: "u1", model, modelId: "m" }),
    ).toEqual({ found: 0, saved: 0 });
    expect(model.doEmbedCalls).toHaveLength(0);
  });
});

describe("embeddingText", () => {
  it("is what the AI would read: title, price, details", () => {
    expect(embeddingText({ title: "FAQ?", content: "Yes." })).toBe(
      "FAQ?\nYes.",
    );
  });
});
