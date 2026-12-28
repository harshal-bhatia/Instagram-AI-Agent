import { describe, expect, it } from "vitest";

import { normalizeUsername } from "@/server/stopped-senders";

describe("normalizeUsername", () => {
  it("matches the way Instagram writes usernames", () => {
    expect(normalizeUsername("@Priya.K_22 ")).toBe("priya.k_22");
    expect(normalizeUsername("shop")).toBe("shop");
  });

  it("refuses anything that can't be a username", () => {
    for (const name of [
      null,
      undefined,
      "",
      "@",
      "two words",
      "a".repeat(31),
    ]) {
      expect(normalizeUsername(name)).toBeNull();
    }
  });
});
