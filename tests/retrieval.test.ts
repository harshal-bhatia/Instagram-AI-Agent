import { describe, expect, it, vi } from "vitest";

import type { Json, KnowledgeKind } from "@/db/types";
import {
  applyCutoff,
  catalogueSummary,
  chooseCorePolicies,
  closestFirst,
  codesIn,
  fitsWhole,
  fuseRankings,
  keywordsOf,
  parseOverview,
  pickWithinBudget,
  rowsToItems,
  searchText,
  selectKnowledge,
  type Match,
} from "@/server/knowledge/retrieval";

describe("keywordsOf", () => {
  it("drops common words and turns longer words into prefixes", () => {
    expect(keywordsOf("Do you have the blue mugs in stock?")).toEqual([
      "blue:*",
      "mug:*",
      "stock:*",
    ]);
  });

  it("drops Hinglish filler and keeps numbers and codes", () => {
    expect(keywordsOf("bhai SKU-114 ka price kya hai? 1499")).toEqual([
      "sku",
      "114",
      "price:*",
      "1499",
    ]);
  });

  it("keeps Hindi words whole, vowel signs included", () => {
    expect(keywordsOf("कुर्ता चाहिए")).toEqual(["कुर्ता:*", "चाहिए:*"]);
  });

  it("removes everything that could break a database query", () => {
    const keywords = keywordsOf("blue' | ! & ( ) : * <-> mug");
    expect(keywords).toEqual(["blue:*", "mug"]);
    for (const k of keywords) expect(k).toMatch(/^[\p{L}\p{M}\p{N}]+(:\*)?$/u);
  });
});

describe("searchText", () => {
  it("adds the customer's last two messages so short follow-ups still match", () => {
    expect(
      searchText("price?", [
        { from: "customer", text: "hi" },
        { from: "customer", text: "the blue mug" },
        { from: "brand", text: "Sure!" },
        { from: "customer", text: "is it handmade" },
      ]),
    ).toBe("the blue mug\nis it handmade\nprice?");
  });
});

function match(
  id: string,
  semantic: number | null,
  keyword: number | null,
  chars = 100,
): Match {
  return {
    id,
    kind: "product",
    title: id,
    content: "",
    metadata: {},
    chars,
    semantic_rank: semantic,
    keyword_rank: keyword,
  };
}

describe("fuseRankings", () => {
  it("puts entries found both ways above entries found one way", () => {
    const ranked = fuseRankings([
      match("meaning-only", 1, null),
      match("words-only", null, 1),
      match("both", 3, 2),
    ]);
    expect(ranked[0]!.id).toBe("both");
  });
});

describe("the search cut-off", () => {
  const scored = (id: string, similarity: number | null, keyword = 1) => ({
    ...match(id, similarity === null ? null : 1, keyword),
    similarity,
  });
  const options = { minSimilarity: 0.62, margin: 0.05, codes: [] };
  const ids = (matches: Match[]) => matches.map((m) => m.id);

  it("keeps only matches close to the best one", () => {
    const kept = applyCutoff(
      [
        scored("large blue planter", 0.78),
        scored("small blue planter", 0.74),
        scored("large green planter", 0.72),
        scored("blue mug", 0.66),
      ],
      options,
    );
    expect(ids(kept)).toEqual(["large blue planter", "small blue planter"]);
  });

  it("keeps nothing for a message about nothing in the shop", () => {
    expect(
      applyCutoff(
        [scored("delivery time", 0.57), scored("ship abroad", 0.55)],
        options,
      ),
    ).toEqual([]);
  });

  it("keeps an entry with the message's product code, however low", () => {
    const plate = { ...scored("plate", 0.6), content: "Code MT134" };
    const kept = applyCutoff([scored("mug", 0.7), plate], {
      ...options,
      codes: codesIn(["mt134:*", "mt134", "stock:*", "60"]),
    });
    expect(ids(kept)).toEqual(["mug", "plate"]);
  });

  it("finds codes, not plain numbers or words", () => {
    expect(codesIn(["mt134", "60", "blue:*", "a1"])).toEqual(["mt134", "a1"]);
  });

  it("keeps keyword matches that have no vector yet, and judges nothing without one", () => {
    expect(
      ids(applyCutoff([scored("mug", 0.7), scored("new", null)], options)),
    ).toEqual(["mug", "new"]);
    const keywordsOnly = [scored("a", null), scored("b", null)];
    expect(applyCutoff(keywordsOnly, options)).toEqual(keywordsOnly);
  });

  it("puts the closest match first, so the budget can't squeeze it out", () => {
    const ranked = closestFirst([
      scored("plate", 0.7),
      scored("plate 2", 0.69),
      scored("breakage section", 0.74),
    ]);
    expect(ranked[0]!.id).toBe("breakage section");
  });
});

describe("pickWithinBudget", () => {
  it("skips what doesn't fit and stops at the item limit", () => {
    const items = [
      match("a", 1, null, 500),
      match("b", 2, null, 900),
      match("c", 3, null, 400),
      match("d", 4, null, 50),
    ];
    expect(pickWithinBudget(items, 1000, 10).map((i) => i.id)).toEqual([
      "a",
      "c",
      "d",
    ]);
    expect(pickWithinBudget(items, 1000, 2).map((i) => i.id)).toEqual([
      "a",
      "c",
    ]);
  });
});

describe("chooseCorePolicies", () => {
  it("keeps whole files together, smallest first, within the budget", () => {
    const file = (source: string) => ({ source, document: true });
    const core = chooseCorePolicies(
      [
        { id: "typed", chars: 300, metadata: {} },
        { id: "big-1", chars: 2000, metadata: file("terms.pdf") },
        { id: "big-2", chars: 2000, metadata: file("terms.pdf") },
        { id: "small-1", chars: 400, metadata: file("returns.pdf") },
        { id: "small-2", chars: 400, metadata: file("returns.pdf") },
      ],
      2000,
    );
    expect(core.sort()).toEqual(["small-1", "small-2", "typed"]);
  });
});

describe("rowsToItems", () => {
  const section = (
    id: string,
    index: number,
    count: number,
    content: string,
    overlap = 0,
  ) => ({
    id,
    kind: "policy" as KnowledgeKind,
    title: `terms.pdf › part ${index + 1}`,
    content,
    metadata: {
      source: "terms.pdf",
      document: true,
      chunk: { index, count, page: 1, overlap, heading: null },
    } as Json,
  });

  it("joins a complete file back into one document without the overlaps", () => {
    const items = rowsToItems([
      section("b", 1, 2, "First end.\n\nSecond part.", 12),
      section("a", 0, 2, "First part. First end."),
    ]);
    expect(items).toEqual([
      {
        kind: "policy",
        title: "terms.pdf",
        content: "First part. First end.\n\nSecond part.",
        price: null,
        document: true,
      },
    ]);
  });

  it("keeps sections separate when only some were found", () => {
    const items = rowsToItems([section("b", 1, 3, "Middle part.")]);
    expect(items).toEqual([
      expect.objectContaining({ title: "terms.pdf › part 2", document: true }),
    ]);
  });
});

describe("overview", () => {
  const overview = parseOverview({
    items: 500,
    chars: 200_000,
    searchable: 499,
    embedded: 450,
    counts: { product: 480, faq: 18, brand_profile: 1, policy: 1 },
    priceMin: 199,
    priceMax: "2499",
    cheapest: [
      { title: "Coaster", price: "₹199" },
      { title: "Bowl", price: "₹249" },
      { bad: true },
    ],
  });

  it("reads the database's JSON defensively", () => {
    expect(overview).toMatchObject({
      items: 500,
      priceMax: 2499,
      cheapest: [
        { title: "Coaster", price: "₹199" },
        { title: "Bowl", price: "₹249" },
      ],
    });
  });

  it("switches to smart search past the SMART_SEARCH_FROM_TOKENS setting", () => {
    const small = { ...overview, chars: 20_000, items: 80 }; // ~5,000 tokens
    expect(fitsWhole(small, 25_000)).toBe(true);
    expect(fitsWhole(small, 5_000)).toBe(true);
    expect(fitsWhole(small, 4_999)).toBe(false);
    expect(fitsWhole(overview, 25_000)).toBe(false);
    // Too many entries to load in one request, however few tokens.
    expect(fitsWhole({ ...small, items: 1500 }, 25_000)).toBe(false);
  });

  it("with 0, always searches, unless there's nothing to search", () => {
    expect(fitsWhole({ ...overview, chars: 40, items: 1 }, 0)).toBe(false);
    expect(fitsWhole({ ...overview, chars: 0, items: 0 }, 0)).toBe(true);
  });

  it("describes the whole catalogue in one line", () => {
    expect(catalogueSummary(overview)).toBe(
      "The full catalogue has 480 products (prices ₹199 to ₹2,499; lowest priced: Coaster (₹199), Bowl (₹249)) and 18 FAQs.",
    );
  });
});

type Call = { table: string; filters: Record<string, unknown> };

function fakeDb({
  overview,
  rows,
  matches = [],
}: {
  overview: Json;
  rows: {
    id: string;
    kind: KnowledgeKind;
    title: string;
    content: string;
    metadata: Json;
    chars: number;
  }[];
  matches?: Match[];
}) {
  const rpc = vi.fn(async (name: string, args: Record<string, unknown>) => {
    void args;
    return name === "knowledge_overview"
      ? { data: overview, error: null }
      : { data: matches, error: null };
  });
  const calls: Call[] = [];
  const from = (table: string) => {
    const call: Call = { table, filters: {} };
    calls.push(call);
    const result = () => {
      let data = rows;
      const { kind, kinds, ids } = call.filters as {
        kind?: string;
        kinds?: string[];
        ids?: string[];
      };
      if (kind) data = data.filter((r) => r.kind === kind);
      if (kinds) data = data.filter((r) => kinds.includes(r.kind));
      if (ids) data = data.filter((r) => ids.includes(r.id));
      return { data, error: null };
    };
    const builder = {
      select: () => builder,
      eq: (column: string, value: unknown) => {
        if (column === "kind") call.filters.kind = value;
        return builder;
      },
      in: (column: string, values: unknown[]) => {
        call.filters[column === "kind" ? "kinds" : "ids"] = values;
        return builder;
      },
      order: () => builder,
      limit: () => builder,
      then: (resolve: (value: unknown) => void) => resolve(result()),
    };
    return builder;
  };
  return { db: { rpc, from } as never, rpc, calls };
}

const product = (id: string, chars = 100) => ({
  id,
  kind: "product" as KnowledgeKind,
  title: `Product ${id}`,
  content: "Nice.",
  metadata: { price: "₹499" } as Json,
  chars,
});

describe("selectKnowledge", () => {
  const input = {
    userId: "u1",
    message: "blue mug price?",
    history: [],
    smartSearchFromTokens: 25_000,
  };

  it("sends everything while the knowledge base is small", async () => {
    const { db, rpc } = fakeDb({
      overview: { items: 2, chars: 300, counts: { product: 2 } },
      rows: [product("a"), product("b")],
    });
    const embed = vi.fn();
    const result = await selectKnowledge({ db, embedQuery: embed }, input);

    expect(result.mode).toBe("full");
    expect(result.items.map((i) => i.title)).toEqual([
      "Product a",
      "Product b",
    ]);
    expect(result.summary).toBeNull();
    // No search needed: no embedding request, no search query.
    expect(embed).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it("sends core policies plus the best matches once it's large", async () => {
    const policy = {
      id: "p1",
      kind: "policy" as KnowledgeKind,
      title: "Returns",
      content: "7 days.",
      metadata: {} as Json,
      chars: 14,
    };
    const { db, rpc } = fakeDb({
      overview: { items: 900, chars: 300_000, counts: { product: 899 } },
      rows: [policy],
      matches: [
        { ...match("m2", 2, null), title: "Second" },
        { ...match("m1", 1, 1), title: "Best" },
      ],
    });
    const embed = vi.fn(async () => [0.1, 0.2]);
    const result = await selectKnowledge({ db, embedQuery: embed }, input);

    expect(result.mode).toBe("search");
    expect(result.search).toBe("hybrid");
    expect(result.items.map((i) => i.title)).toEqual([
      "Returns",
      "Best",
      "Second",
    ]);
    expect(result.ids).toEqual(["p1", "m1", "m2"]);
    expect(result.summary).toContain("899 products");
    expect(embed).toHaveBeenCalledWith("blue mug price?");
    expect(rpc).toHaveBeenLastCalledWith(
      "match_knowledge",
      expect.objectContaining({
        p_user_id: "u1",
        p_keywords: ["blue:*", "mug", "price:*"],
        p_embedding: [0.1, 0.2],
        p_exclude: ["p1"],
      }),
    );
  });

  it("uses smart search for a small knowledge base when the setting is lower", async () => {
    const { db, rpc } = fakeDb({
      // ~3,000 tokens: sent whole at 25,000, searched at 2,000.
      overview: { items: 40, chars: 12_000, counts: { product: 40 } },
      rows: [],
      matches: [match("m1", 1, 1)],
    });
    const result = await selectKnowledge(
      { db, embedQuery: async () => [0.3] },
      { ...input, smartSearchFromTokens: 2_000 },
    );
    expect(result.mode).toBe("search");
    expect(rpc).toHaveBeenLastCalledWith("match_knowledge", expect.anything());
  });

  it("falls back to keywords when the message can't be embedded", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { db, rpc } = fakeDb({
      overview: { items: 2000, chars: 300_000, counts: { product: 2000 } },
      rows: [],
      matches: [match("m1", null, 1)],
    });
    const result = await selectKnowledge(
      {
        db,
        embedQuery: async () => {
          throw new Error("429 Too Many Requests");
        },
      },
      input,
    );
    expect(result.search).toBe("keywords");
    expect(result.items).toHaveLength(1);
    expect(rpc).toHaveBeenLastCalledWith(
      "match_knowledge",
      expect.objectContaining({ p_embedding: null }),
    );
    warn.mockRestore();
  });

  it("explains what to do when the migration hasn't been run", async () => {
    const db = {
      rpc: async () => ({
        data: null,
        error: { code: "PGRST202", message: "Could not find the function" },
      }),
    } as never;
    await expect(
      selectKnowledge({ db, embedQuery: null }, input),
    ).rejects.toThrow(
      "run supabase/migrations/20261216090000_smart_knowledge.sql",
    );
  });
});
