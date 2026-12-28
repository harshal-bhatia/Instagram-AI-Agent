import { createHmac } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  parseSignedRequest,
  signPayload,
  verifyWebhookSignature,
} from "@/server/instagram/signature";

const secret = "app-secret";
const body = '{"object":"instagram","entry":[]}';
const header = `sha256=${signPayload(body, secret)}`;

describe("verifyWebhookSignature", () => {
  it("accepts a correct signature", () => {
    expect(verifyWebhookSignature(body, header, [secret])).toBe(true);
  });

  it("accepts a signature made with any configured secret", () => {
    expect(verifyWebhookSignature(body, header, ["other", secret])).toBe(true);
  });

  it("rejects a body that was changed after signing", () => {
    expect(verifyWebhookSignature(`${body} `, header, [secret])).toBe(false);
  });

  it("rejects the wrong secret", () => {
    expect(verifyWebhookSignature(body, header, ["wrong"])).toBe(false);
  });

  it.each([
    ["missing", null],
    ["without the sha256= prefix", signPayload(body, secret)],
    ["empty", "sha256="],
    ["not hex", "sha256=zzzz"],
  ])("rejects a header that is %s", (_label, value) => {
    expect(verifyWebhookSignature(body, value, [secret])).toBe(false);
  });

  it("rejects everything when no secret is configured", () => {
    expect(verifyWebhookSignature(body, header, [])).toBe(false);
  });
});

function makeSignedRequest(payload: object, signingSecret: string) {
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = createHmac("sha256", signingSecret)
    .update(encoded)
    .digest("base64url");
  return `${signature}.${encoded}`;
}

describe("parseSignedRequest", () => {
  const payload = {
    algorithm: "HMAC-SHA256",
    issued_at: 1765600000,
    user_id: "17841400000000000",
  };

  it("decodes a correctly signed request", () => {
    expect(
      parseSignedRequest(makeSignedRequest(payload, secret), [secret]),
    ).toEqual(payload);
  });

  it("returns null for the wrong secret", () => {
    expect(
      parseSignedRequest(makeSignedRequest(payload, "other"), [secret]),
    ).toBeNull();
  });

  it("returns null for a tampered payload", () => {
    const [signature] = makeSignedRequest(payload, secret).split(".");
    const forged = Buffer.from(
      JSON.stringify({ ...payload, user_id: "someone-else" }),
    ).toString("base64url");
    expect(parseSignedRequest(`${signature}.${forged}`, [secret])).toBeNull();
  });

  it("returns null for an unexpected algorithm", () => {
    expect(
      parseSignedRequest(
        makeSignedRequest({ ...payload, algorithm: "NONE" }, secret),
        [secret],
      ),
    ).toBeNull();
  });

  it.each(["", "no-dot", ".", "abc."])("returns null for %j", (value) => {
    expect(parseSignedRequest(value, [secret])).toBeNull();
  });
});
