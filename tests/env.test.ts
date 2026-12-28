import { describe, expect, it } from "vitest";

import {
  parseEnv,
  parseServerEnv,
  shouldSkipEnvValidation,
} from "@/lib/env-schema";

const valid = {
  NEXT_PUBLIC_APP_URL: "http://localhost:3000",
  NEXT_PUBLIC_SUPABASE_URL: "https://abc.supabase.co",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
};

describe("parseEnv", () => {
  it("returns the values when everything is set", () => {
    expect(parseEnv(valid)).toEqual(valid);
  });

  it("names every missing variable in one error", () => {
    expect(() => parseEnv({})).toThrowError(
      /NEXT_PUBLIC_APP_URL[\s\S]*NEXT_PUBLIC_SUPABASE_URL[\s\S]*NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY/,
    );
  });

  it("rejects a malformed URL", () => {
    expect(() =>
      parseEnv({ ...valid, NEXT_PUBLIC_SUPABASE_URL: "not a url" }),
    ).toThrowError(/NEXT_PUBLIC_SUPABASE_URL/);
  });

  it("rejects a Supabase URL with a path such as /rest/v1/", () => {
    expect(() =>
      parseEnv({
        ...valid,
        NEXT_PUBLIC_SUPABASE_URL: "https://abc.supabase.co/rest/v1/",
      }),
    ).toThrowError(/without \/rest\/v1/);
  });

  it("accepts a Supabase URL with a trailing slash", () => {
    expect(() =>
      parseEnv({
        ...valid,
        NEXT_PUBLIC_SUPABASE_URL: "https://abc.supabase.co/",
      }),
    ).not.toThrow();
  });

  it("rejects an empty key", () => {
    expect(() =>
      parseEnv({ ...valid, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "" }),
    ).toThrowError(/NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY/);
  });

  it("points to .env.example in the error", () => {
    expect(() => parseEnv({})).toThrowError(/\.env\.example/);
  });
});

describe("SMART_SEARCH_FROM_TOKENS", () => {
  const server = {
    SUPABASE_SECRET_KEY: "secret",
    TOKEN_ENCRYPTION_KEY: Buffer.alloc(32).toString("base64"),
  };
  const read = (value?: string) =>
    parseServerEnv({ ...server, SMART_SEARCH_FROM_TOKENS: value })
      .SMART_SEARCH_FROM_TOKENS;

  it("defaults to 8000 when missing or empty", () => {
    expect(read(undefined)).toBe(8_000);
    expect(read("")).toBe(8_000);
    expect(read("  ")).toBe(8_000);
  });

  it("accepts 0 (always smart search) and other whole numbers", () => {
    expect(read("0")).toBe(0);
    expect(read("8000")).toBe(8000);
  });

  it("rejects values that aren't a sensible token count", () => {
    expect(() => read("8k")).toThrow("SMART_SEARCH_FROM_TOKENS");
    expect(() => read("-1")).toThrow("Use 0 or more");
    expect(() => read("7.5")).toThrow("whole number");
    expect(() => read("300000")).toThrow("at most 250000");
  });
});

describe("shouldSkipEnvValidation", () => {
  it("skips only when SKIP_ENV_VALIDATION is exactly 1", () => {
    expect(shouldSkipEnvValidation({ SKIP_ENV_VALIDATION: "1" })).toBe(true);
    expect(shouldSkipEnvValidation({ SKIP_ENV_VALIDATION: "true" })).toBe(
      false,
    );
    expect(shouldSkipEnvValidation({})).toBe(false);
  });
});

describe("the search cut-off settings", () => {
  const server = {
    SUPABASE_SECRET_KEY: "secret",
    TOKEN_ENCRYPTION_KEY: Buffer.alloc(32).toString("base64"),
  };
  const read = (value?: string) =>
    parseServerEnv({ ...server, SEARCH_MIN_SIMILARITY: value })
      .SEARCH_MIN_SIMILARITY;

  it("are left unset when missing or empty, so the measured defaults apply", () => {
    expect(read(undefined)).toBeUndefined();
    expect(read("")).toBeUndefined();
  });

  it("take a number from 0 to 1", () => {
    expect(read("0.7")).toBe(0.7);
    expect(() => read("62")).toThrow("from 0 to 1");
    expect(() =>
      parseServerEnv({ ...server, SEARCH_SIMILARITY_MARGIN: "-0.1" }),
    ).toThrow("from 0 to 1");
  });
});
