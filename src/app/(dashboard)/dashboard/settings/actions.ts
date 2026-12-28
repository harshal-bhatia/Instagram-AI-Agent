"use server";

import { refresh } from "next/cache";

import { actionFailed } from "@/lib/action-failed";
import { getCurrentUser } from "@/lib/auth/dal";
import type { FormState } from "@/lib/form-state";
import { getEmailConfig, sendDraftEmail } from "@/lib/notifications";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { isValidTimeZone } from "@/lib/time";
import { getAccess } from "@/server/access";
import { AUTO_SENDABLE_INTENTS } from "@/server/approval/rules";
import { sampleNotice } from "@/server/notifications/notice";
import { parseTime } from "@/server/notifications/quiet-hours";

export async function saveApprovalSettings(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const user = await getCurrentUser();
  const allowed = new Set<string>(AUTO_SENDABLE_INTENTS);
  const intents = formData
    .getAll("autoSendIntents")
    .filter((v): v is string => typeof v === "string" && allowed.has(v));

  const supabase = await createClient();
  const { error } = await supabase
    .from("settings")
    .update({
      // Checkboxes are absent from the form data when unticked.
      require_approval_dms: formData.get("autoSendAllDms") !== "on",
      require_approval_comments: formData.get("autoSendAllComments") !== "on",
      auto_send_intents: [...new Set(intents)],
    })
    .eq("user_id", user.id);
  if (error) return actionFailed(user, "Saving settings", error);

  refresh();
  return { ok: true, message: "Saved." };
}

export async function saveTimeZone(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const user = await getCurrentUser();
  const timezone = formData.get("timezone");
  if (typeof timezone !== "string" || !isValidTimeZone(timezone)) {
    return { error: "Choose a time zone from the list." };
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("settings")
    .update({ timezone })
    .eq("user_id", user.id);
  if (error) return actionFailed(user, "Saving settings", error);

  refresh();
  return { ok: true, message: "Saved." };
}

export async function saveNotificationSettings(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const user = await getCurrentUser();

  let quiet: { start: string; end: string } | null = null;
  if (formData.get("quietHours") === "on") {
    const start = String(formData.get("quietStart") ?? "");
    const end = String(formData.get("quietEnd") ?? "");
    if (parseTime(start) === null || parseTime(end) === null) {
      return { error: "Choose when quiet hours start and end." };
    }
    if (parseTime(start) === parseTime(end)) {
      return { error: "Quiet hours can't start and end at the same time." };
    }
    quiet = { start, end };
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("settings")
    .update({
      notify_email: formData.get("notifyEmail") === "on",
      quiet_hours_start: quiet?.start ?? null,
      quiet_hours_end: quiet?.end ?? null,
    })
    .eq("user_id", user.id);
  if (error) return actionFailed(user, "Saving settings", error);

  refresh();
  return { ok: true, message: "Saved." };
}

export async function sendTestNotification(): Promise<FormState> {
  const user = await getCurrentUser();
  const db = createAdminClient();
  if (!user.isAdmin && (await getAccess(db, user.id)) !== "approved") {
    return { error: "Emails start once your account is approved." };
  }
  if (!getEmailConfig()) {
    return actionFailed(
      user,
      "Sending a test email",
      "RESEND_API_KEY isn't set on the server.",
    );
  }

  const { data: settings } = await db
    .from("settings")
    .select("timezone")
    .eq("user_id", user.id)
    .maybeSingle();
  const notice = sampleNotice(user.id, settings?.timezone || "UTC");

  try {
    await sendDraftEmail(db, notice, { test: true });
  } catch (error) {
    return actionFailed(user, "Sending a test email", error);
  }
  return { ok: true, message: `Sent to ${user.email}.` };
}
