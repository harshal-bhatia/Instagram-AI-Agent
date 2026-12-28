"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { requireAdmin } from "@/lib/auth/dal";
import { env } from "@/lib/env";
import type { FormState } from "@/lib/form-state";
import { getTokenCipher } from "@/lib/instagram";
import { getMetaSigningSecrets } from "@/lib/server-env";
import { createAdminClient } from "@/lib/supabase/admin";
import { signPayload } from "@/server/instagram/signature";
import { savePost } from "@/server/instagram/posts";
import { createTestAccount, findTestAccount } from "@/server/instagram/store";
import {
  buildCommentPayload,
  buildDmPayload,
  buildOwnerDmPayload,
} from "@/server/instagram/test-payloads";

export async function createTestInstagramAccount() {
  const user = await requireAdmin();
  await createTestAccount(
    createAdminClient(),
    user.id,
    getTokenCipher().encrypt("test-token-not-valid-on-instagram"),
  );
  refresh();
}

const simulateSchema = z.object({
  // owner_dm: the shop's own reply, typed in the Instagram app.
  channel: z.enum(["dm", "comment", "owner_dm"]),
  text: z.string().trim().min(1, "Type a message to send.").max(1000),
  caption: z.string().trim().max(2200).optional(),
});

const DM_CUSTOMER = "test_customer_1";
const COMMENT_CUSTOMER = "test_customer_2";
const TEST_MEDIA = "test_media_1";

export async function simulateIncomingMessage(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const user = await requireAdmin();
  const parsed = simulateSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Check the form." };
  }

  const [secret] = getMetaSigningSecrets();
  if (!secret) {
    return {
      error:
        "INSTAGRAM_APP_SECRET isn't set on the server. Any value works until you have a Meta app.",
    };
  }

  const db = createAdminClient();
  const account = await findTestAccount(db, user.id);
  if (!account) return { error: "Create the test account first." };

  const { channel, text, caption } = parsed.data;
  if (channel === "comment") {
    await savePost(db, {
      userId: user.id,
      igAccountId: account.id,
      mediaId: TEST_MEDIA,
      caption: caption || null,
      mediaType: "VIDEO",
      permalink: null,
    });
  }
  const payload =
    channel === "dm"
      ? buildDmPayload({
          accountIgId: account.ig_user_id,
          senderId: DM_CUSTOMER,
          text,
        })
      : channel === "owner_dm"
        ? buildOwnerDmPayload({
            accountIgId: account.ig_user_id,
            customerId: DM_CUSTOMER,
            text,
          })
        : buildCommentPayload({
            accountIgId: account.ig_user_id,
            senderId: COMMENT_CUSTOMER,
            senderUsername: "test.customer",
            text,
            mediaId: TEST_MEDIA,
          });

  const body = JSON.stringify(payload);
  const response = await fetch(
    new URL("/api/webhooks/instagram", env.NEXT_PUBLIC_APP_URL),
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Hub-Signature-256": `sha256=${signPayload(body, secret)}`,
      },
      body,
      cache: "no-store",
    },
  ).catch((error: unknown) => {
    console.error("[testing] calling the webhook failed", error);
    return null;
  });

  if (!response?.ok) {
    return {
      error: response
        ? `The webhook rejected the test message (status ${response.status}). Check the server log.`
        : "The webhook couldn't be reached. Is NEXT_PUBLIC_APP_URL right?",
    };
  }
  const result = (await response.json()) as {
    queued?: number;
    ownerReplies?: number;
  };

  refresh();
  if (channel === "owner_dm") {
    return result.ownerReplies
      ? {
          ok: true,
          message:
            "Your reply was saved. The AI will see it when the customer writes again.",
        }
      : {
          error:
            "Your reply wasn't saved. Has the post captions and owner replies migration been run?",
        };
  }
  return {
    ok: true,
    message: result.queued
      ? `Test ${channel === "dm" ? "DM" : "comment"} received. The AI is writing a reply.`
      : "The message was saved, but the job runner didn't answer. Is Inngest running?",
  };
}
