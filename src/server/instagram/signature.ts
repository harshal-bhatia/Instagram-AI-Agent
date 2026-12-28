import { createHmac, timingSafeEqual } from "node:crypto";

function safeEqual(a: Buffer, b: Buffer) {
  return a.length === b.length && timingSafeEqual(a, b);
}

export function signPayload(payload: string, secret: string) {
  return createHmac("sha256", secret).update(payload, "utf8").digest("hex");
}

export function verifyWebhookSignature(
  rawBody: string,
  header: string | null,
  secrets: string[],
): boolean {
  if (!header?.startsWith("sha256=")) return false;
  const received = Buffer.from(header.slice("sha256=".length), "hex");
  if (received.length === 0) return false;

  return secrets.some((secret) =>
    safeEqual(received, Buffer.from(signPayload(rawBody, secret), "hex")),
  );
}

export type SignedRequestPayload = {
  user_id?: string;
  algorithm?: string;
  issued_at?: number;
  [key: string]: unknown;
};

export function parseSignedRequest(
  signedRequest: string,
  secrets: string[],
): SignedRequestPayload | null {
  const [encodedSignature, encodedPayload] = signedRequest.split(".", 2);
  if (!encodedSignature || !encodedPayload) return null;

  const signature = Buffer.from(encodedSignature, "base64url");
  const valid = secrets.some((secret) =>
    safeEqual(
      signature,
      createHmac("sha256", secret).update(encodedPayload).digest(),
    ),
  );
  if (!valid) return null;

  try {
    const payload: unknown = JSON.parse(
      Buffer.from(encodedPayload, "base64url").toString("utf8"),
    );
    if (typeof payload !== "object" || payload === null) return null;
    const { algorithm } = payload as SignedRequestPayload;
    if (algorithm && algorithm.toUpperCase() !== "HMAC-SHA256") return null;
    return payload as SignedRequestPayload;
  } catch {
    return null;
  }
}
