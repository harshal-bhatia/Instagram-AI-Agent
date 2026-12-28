"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { decide, QUEUE_DOWN } from "@/lib/decisions";
import type { FormState } from "@/lib/form-state";
import { GENERIC_ERROR } from "@/lib/friendly-errors";
import { getLinkSigner } from "@/lib/notifications";
import { createAdminClient } from "@/lib/supabase/admin";

const schema = z.object({
  token: z.string().max(200),
  decision: z.enum(["approve", "reject"]),
  text: z.string().optional(),
  replyType: z.enum(["comment_reply", "private_reply"]).optional(),
});

export async function decideFromReviewLink(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success)
    return { error: "Something was missing. Reload and try again." };

  const draftId = getLinkSigner().verify(parsed.data.token);
  if (!draftId) {
    return { error: "This link has expired. Open the dashboard to decide." };
  }
  const { data: draft, error } = await createAdminClient()
    .from("drafts")
    .select("user_id")
    .eq("id", draftId)
    .maybeSingle();
  if (error) {
    console.error("[review] loading the draft failed", error.message);
    return { error: GENERIC_ERROR };
  }
  if (!draft) return { error: "This reply no longer exists." };

  const outcome = await decide({
    draftId,
    userId: draft.user_id,
    actorId: draft.user_id,
    via: "email",
    decision:
      parsed.data.decision === "reject"
        ? { kind: "reject" }
        : {
            kind: "approve",
            text: parsed.data.text ?? "",
            replyType: parsed.data.replyType,
          },
  });
  refresh();
  if (!outcome.ok) return { error: outcome.message };
  if (outcome.status === "rejected") return { ok: true, message: "Rejected." };
  return outcome.queued
    ? { ok: true, message: "Sending…" }
    : { message: QUEUE_DOWN };
}
