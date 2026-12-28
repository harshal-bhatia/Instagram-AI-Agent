import { randomBytes } from "node:crypto";

import { describe, expect, it } from "vitest";

import { createTokenCipher } from "@/server/crypto/token-cipher";

const key = randomBytes(32).toString("base64");

describe("createTokenCipher", () => {
  it("round-trips a token", () => {
    const cipher = createTokenCipher(key);
    const token = "IGAAexampleLongLivedToken123";
    expect(cipher.decrypt(cipher.encrypt(token))).toBe(token);
  });

  it("never stores the token in plain text and uses a fresh IV each time", () => {
    const cipher = createTokenCipher(key);
    const a = cipher.encrypt("same-token");
    const b = cipher.encrypt("same-token");
    expect(a).not.toContain("same-token");
    expect(a).not.toBe(b);
    expect(a.startsWith("v1.")).toBe(true);
  });

  it("rejects a tampered value", () => {
    const cipher = createTokenCipher(key);
    const [version, iv, tag, data] = cipher.encrypt("secret").split(".");
    const flipped = Buffer.from(data!, "base64url");
    flipped[0] = flipped[0]! ^ 1;
    const tampered = [version, iv, tag, flipped.toString("base64url")].join(
      ".",
    );
    expect(() => cipher.decrypt(tampered)).toThrow();
  });

  it("fails to decrypt with a different key", () => {
    const encrypted = createTokenCipher(key).encrypt("secret");
    const other = createTokenCipher(randomBytes(32).toString("base64"));
    expect(() => other.decrypt(encrypted)).toThrow();
  });

  it("refuses a key that isn't 32 bytes", () => {
    expect(() => createTokenCipher(randomBytes(16).toString("base64"))).toThrow(
      /32 bytes/,
    );
  });
});
