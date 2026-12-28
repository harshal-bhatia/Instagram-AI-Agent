"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { getCurrentUser } from "@/lib/auth/dal";
import { decide, QUEUE_DOWN, queueSend } from "@/lib/decisions";
import { actionFailed } from "@/lib/action-failed";
import type { FormState } from "@/lib/form-state";
import { draftRequest, inngest } from "@/lib/inngest/client";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { retryFailedSend } from "@/server/approval/store";
import { setEventStatus } from "@/server/drafting/store";

const decisionSchema = z.object({
  draftId: z.uuid(),
  decision: z.enum(["approve", "reject", "retry"]),
  text: z.string().optional(),
  replyType: z.enum(["comment_reply", "private_reply"]).optional(),
});

export async function decideOnDraft(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const user = await getCurrentUser();
  const parsed = decisionSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success)
    return { error: "Something was missing. Reload and try again." };
  const { draftId, decision } = parsed.data;
  const queueDown = {
    message: user.isAdmin
      ? `${QUEUE_DOWN} (Admin: the job runner didn't answer. Is Inngest running?)`
      : QUEUE_DOWN,
  };

  // RLS: this returns the draft only if it belongs to the user.
  const supabase = await createClient();
  const { data: draft, error } = await supabase
    .from("drafts")
    .select("id")
    .eq("id", draftId)
    .maybeSingle();
  if (error) return actionFailed(user, "Loading the draft", error);
  if (!draft) return { error: "This reply no longer exists." };

  if (decision === "retry") {
    const ok = await retryFailedSend(createAdminClient(), {
      draftId,
      userId: user.id,
      actorId: user.id,
    });
    if (!ok) return { error: "This reply was already handled." };
    const queued = await queueSend(draftId, String(Date.now()));
    refresh();
    return queued ? { ok: true, message: "Sending again…" } : queueDown;
  }

  const outcome = await decide({
    draftId,
    userId: user.id,
    actorId: user.id,
    via: "dashboard",
    decision:
      decision === "reject"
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
  return outcome.queued ? { ok: true, message: "Sending…" } : queueDown;
}

export async function retryDrafting(formData: FormData) {
  await getCurrentUser();
  const eventId = z.uuid().safeParse(formData.get("eventId"));
  if (!eventId.success) return;

  const supabase = await createClient();
  const { data: event } = await supabase
    .from("events")
    .select("id")
    .eq("id", eventId.data)
    .eq("status", "failed")
    .maybeSingle();
  if (!event) return;

  await setEventStatus(createAdminClient(), event.id, "received");
  try {
    await inngest.send(draftRequest(event.id, String(Date.now())));
  } catch (error) {
    // Left as "received": the scheduled job re-queues it within the hour.
    console.error("[inbox] queueing the draft failed", error);
  }
  refresh();
}
