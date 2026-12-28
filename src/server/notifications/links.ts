import { createHmac, timingSafeEqual } from "node:crypto";

export const REVIEW_LINK_TTL_MS = 8 * 24 * 60 * 60 * 1000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SIGNATURE_BYTES = 18;

export type LinkSigner = {
  sign(draftId: string, expiresAt: Date): string;
  verify(token: string, now?: Date): string | null;
};

export function createLinkSigner(secretKey: string): LinkSigner {
  const key = createHmac("sha256", Buffer.from(secretKey, "base64"))
    .update("review-links-v1")
    .digest();
  const signatureOf = (payload: Buffer) =>
    createHmac("sha256", key)
      .update(payload)
      .digest()
      .subarray(0, SIGNATURE_BYTES);

  return {
    sign(draftId, expiresAt) {
      if (!UUID.test(draftId)) throw new Error("Not a draft ID.");
      const payload = Buffer.alloc(20);
      Buffer.from(draftId.replaceAll("-", ""), "hex").copy(payload);
      payload.writeUInt32BE(Math.floor(expiresAt.getTime() / 1000), 16);
      return `${payload.toString("base64url")}.${signatureOf(payload).toString("base64url")}`;
    },

    verify(token, now = new Date()) {
      const [encoded, signature, extra] = token.split(".");
      if (!encoded || !signature || extra !== undefined) return null;
      const payload = Buffer.from(encoded, "base64url");
      const given = Buffer.from(signature, "base64url");
      if (payload.length !== 20 || given.length !== SIGNATURE_BYTES) {
        return null;
      }
      if (!timingSafeEqual(given, signatureOf(payload))) return null;
      if (payload.readUInt32BE(16) * 1000 < now.getTime()) return null;

      const hex = payload.subarray(0, 16).toString("hex");
      return [
        hex.slice(0, 8),
        hex.slice(8, 12),
        hex.slice(12, 16),
        hex.slice(16, 20),
        hex.slice(20),
      ].join("-");
    },
  };
}

export const REVIEW_ACTIONS = ["approve", "edit", "reject"] as const;
export type ReviewAction = (typeof REVIEW_ACTIONS)[number];

export function reviewActionUrl(reviewUrl: string, action: ReviewAction) {
  const url = new URL(reviewUrl);
  url.searchParams.set("do", action);
  return url.toString();
}

export function parseReviewAction(value: unknown): ReviewAction | null {
  return REVIEW_ACTIONS.find((action) => action === value) ?? null;
}
