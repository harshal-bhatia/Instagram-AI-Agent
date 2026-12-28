import { timingSafeEqual } from "node:crypto";

import type { NextRequest } from "next/server";

import { draftRequest, inngest } from "@/lib/inngest/client";
import { getMetaSigningSecrets, serverEnv } from "@/lib/server-env";
import { createAdminClient } from "@/lib/supabase/admin";
import { verifyWebhookSignature } from "@/server/instagram/signature";
import { ingestEvents, ingestOwnerReplies } from "@/server/instagram/store";
import { parseWebhook } from "@/server/instagram/webhook-parser";

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const expected = serverEnv.INSTAGRAM_WEBHOOK_VERIFY_TOKEN;
  const received = params.get("hub.verify_token");
  const challenge = params.get("hub.challenge");

  if (!expected) {
    return new Response("Webhook verify token is not configured", {
      status: 503,
    });
  }

  const tokenMatches =
    received !== null &&
    received.length === expected.length &&
    timingSafeEqual(Buffer.from(received), Buffer.from(expected));

  if (params.get("hub.mode") === "subscribe" && tokenMatches && challenge) {
    return new Response(challenge, {
      status: 200,
      headers: { "Content-Type": "text/plain" },
    });
  }
  return new Response("Forbidden", { status: 403 });
}

export async function POST(request: NextRequest) {
  const secrets = getMetaSigningSecrets();
  if (secrets.length === 0) {
    return new Response("Instagram app secret is not configured", {
      status: 503,
    });
  }

  const rawBody = await request.text();
  const signature = request.headers.get("x-hub-signature-256");
  if (!verifyWebhookSignature(rawBody, signature, secrets)) {
    return new Response("Invalid signature", { status: 401 });
  }

  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return new Response("Invalid JSON", { status: 400 });
  }

  const { events, ownerReplies } = parseWebhook(body);
  const db = createAdminClient();
  let result;
  try {
    result = await ingestEvents(db, events);
  } catch (error) {
    console.error("[webhook] storing events failed", error);
    return new Response("Failed to store events", { status: 500 });
  }

  let ownerRepliesStored = 0;
  try {
    ownerRepliesStored = await ingestOwnerReplies(db, ownerReplies);
  } catch (error) {
    console.error("[webhook] storing the shop's own replies failed", error);
  }

  let queued = 0;
  if (result.storedEventIds.length > 0) {
    try {
      await inngest.send(result.storedEventIds.map((id) => draftRequest(id)));
      queued = result.storedEventIds.length;
    } catch (error) {
      console.error("[webhook] queueing drafts failed", error);
    }
  }

  return Response.json({
    received: events.length,
    stored: result.stored,
    duplicates: result.duplicates,
    skipped: result.skipped,
    queued,
    ownerReplies: ownerRepliesStored,
  });
}
