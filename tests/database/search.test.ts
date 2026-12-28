import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { keywordCases } from "../../evals/catalogue";
import { openSearchShop, positionOf } from "../../evals/search-shop";

let shop: Awaited<ReturnType<typeof openSearchShop>>;
beforeAll(async () => {
  shop = await openSearchShop(null);
}, 60_000);
afterAll(() => shop.close());

describe("smart search by keywords", () => {
  it.each(keywordCases)("finds it for “$message”", async (c) => {
    const { found, how } = await shop.search(c, null);
    expect(how).toBe("keywords");
    // Near the top, so it's read even when other matches are long.
    expect(positionOf(found, c), found.join(", ")).toBeGreaterThan(0);
    expect(positionOf(found, c), found.join(", ")).toBeLessThanOrEqual(3);
  });
});
