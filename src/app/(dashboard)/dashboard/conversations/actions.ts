"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { actionFailed } from "@/lib/action-failed";
import { getCurrentUser } from "@/lib/auth/dal";
import type { FormState } from "@/lib/form-state";
import { createClient } from "@/lib/supabase/server";
import { normalizeUsername } from "@/server/stopped-senders";

const id = z.uuid();

async function loadConversation(conversationId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("conversations")
    .select("ig_account_id, participant_ig_id, participant_username")
    .eq("id", conversationId)
    .maybeSingle();
  return { supabase, conversation: data, error };
}

export async function stopReplying(conversationId: string): Promise<FormState> {
  const user = await getCurrentUser();
  if (!id.safeParse(conversationId).success) {
    return { error: "Something was missing. Reload and try again." };
  }
  const { supabase, conversation, error } =
    await loadConversation(conversationId);
  if (error) return actionFailed(user, "Loading the conversation", error);
  if (!conversation) return { error: "This conversation no longer exists." };

  const { error: insertError } = await supabase.from("stopped_senders").insert({
    user_id: user.id,
    ig_account_id: conversation.ig_account_id,
    sender_ig_id: conversation.participant_ig_id,
    sender_username: normalizeUsername(conversation.participant_username),
  });
  // 23505: already stopped, for example after a double click.
  if (insertError && insertError.code !== "23505") {
    return actionFailed(user, "Stopping replies", insertError);
  }
  refresh();
  return { ok: true };
}

export async function resumeReplying(
  conversationId: string,
): Promise<FormState> {
  const user = await getCurrentUser();
  if (!id.safeParse(conversationId).success) {
    return { error: "Something was missing. Reload and try again." };
  }
  const { supabase, conversation, error } =
    await loadConversation(conversationId);
  if (error) return actionFailed(user, "Loading the conversation", error);
  if (!conversation) return { error: "This conversation no longer exists." };

  const username = normalizeUsername(conversation.participant_username);
  const removals = [
    supabase
      .from("stopped_senders")
      .delete()
      .eq("ig_account_id", conversation.ig_account_id)
      .eq("sender_ig_id", conversation.participant_ig_id),
    ...(username
      ? [
          supabase
            .from("stopped_senders")
            .delete()
            .eq("ig_account_id", conversation.ig_account_id)
            .eq("sender_username", username),
        ]
      : []),
  ];
  for (const { error: deleteError } of await Promise.all(removals)) {
    if (deleteError) return actionFailed(user, "Resuming replies", deleteError);
  }
  refresh();
  return { ok: true };
}

export async function resumeReplyingTo(formData: FormData) {
  const user = await getCurrentUser();
  const stoppedId = id.safeParse(formData.get("stoppedId"));
  if (!stoppedId.success) return;

  const supabase = await createClient();
  const { error } = await supabase
    .from("stopped_senders")
    .delete()
    .eq("id", stoppedId.data);
  if (error) actionFailed(user, "Resuming replies", error);
  refresh();
}
