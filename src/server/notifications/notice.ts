import type { SupabaseClient } from "@supabase/supabase-js";

import type {
  Channel,
  Database,
  DecisionSource,
  DraftStatus,
  ReplyType,
} from "@/db/types";

export type DraftNotice = {
  draftId: string;
  userId: string;
  status: DraftStatus;
  channel: Channel;
  replyType: ReplyType;
  customer: string;
  account: string | null;
  message: string;
  reply: string;
  intent: string | null;
  needsHuman: boolean;
  reason: string | null;
  expiresAt: string | null;
  decidedVia: DecisionSource | null;
  error: string | null;
  timeZone: string;
};

type Db = SupabaseClient<Database>;

function fail(what: string, error: { message: string }): never {
  throw new Error(`${what}: ${error.message}`);
}

export async function loadDraftNotice(
  db: Db,
  draftId: string,
): Promise<DraftNotice | null> {
  const { data: draft, error } = await db
    .from("drafts")
    .select(
      "id, user_id, ig_account_id, event_id, reply_type, text, edited_text, intent, needs_human, ai_reason, status, expires_at, decided_via, error",
    )
    .eq("id", draftId)
    .maybeSingle();
  if (error) fail("Loading the draft", error);
  if (!draft) return null;

  const [event, account, settings] = await Promise.all([
    db
      .from("events")
      .select("channel, sender_username, text")
      .eq("id", draft.event_id)
      .single(),
    db
      .from("ig_accounts")
      .select("username")
      .eq("id", draft.ig_account_id)
      .maybeSingle(),
    db
      .from("settings")
      .select("timezone")
      .eq("user_id", draft.user_id)
      .maybeSingle(),
  ]);
  if (event.error) fail("Loading the message", event.error);
  if (account.error) fail("Loading the account", account.error);
  if (settings.error) fail("Loading settings", settings.error);

  return {
    draftId: draft.id,
    userId: draft.user_id,
    status: draft.status,
    channel: event.data.channel,
    replyType: draft.reply_type,
    customer: event.data.sender_username
      ? `@${event.data.sender_username}`
      : "a customer",
    account: account.data ? `@${account.data.username}` : null,
    message: event.data.text ?? "",
    reply: draft.edited_text ?? draft.text,
    intent: draft.intent,
    needsHuman: draft.needs_human,
    reason: draft.ai_reason,
    expiresAt: draft.expires_at,
    decidedVia: draft.decided_via,
    error: draft.error,
    timeZone: settings.data?.timezone || "UTC",
  };
}

export function noticeTitle(notice: DraftNotice): string {
  const what = notice.channel === "dm" ? "DM" : "comment";
  return `New ${what} from ${notice.customer}`;
}

export function replyTarget(notice: DraftNotice): string {
  switch (notice.replyType) {
    case "dm":
      return "Sent as a DM";
    case "private_reply":
      return "Sent as a private DM";
    case "comment_reply":
      return "Posted publicly under the comment";
  }
}

export function truncate(text: string, max: number): string {
  const clean = text.trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

export function deadlineText(
  notice: Pick<DraftNotice, "expiresAt" | "timeZone">,
): string | null {
  if (!notice.expiresAt) return null;
  const when = new Date(notice.expiresAt);
  if (Number.isNaN(when.getTime())) return null;
  let formatted: string;
  try {
    formatted = new Intl.DateTimeFormat("en-US", {
      weekday: "short",
      hour: "numeric",
      minute: "2-digit",
      timeZone: notice.timeZone,
    }).format(when);
  } catch {
    formatted = when.toUTCString();
  }
  return `Reply by ${formatted}`;
}

export function attentionText(notice: DraftNotice): string | null {
  if (!notice.needsHuman) return null;
  return notice.reason?.trim()
    ? `Needs you: ${truncate(notice.reason, 300)}`
    : "Needs you: the AI wasn't sure about this one.";
}

const VIA: Record<DecisionSource, string> = {
  dashboard: "on the dashboard",
  email: "from the email",
  slack: "in Slack",
  telegram: "in Telegram",
  auto: "automatically",
};

export function statusText(notice: DraftNotice): string | null {
  const via = notice.decidedVia ? ` ${VIA[notice.decidedVia]}` : "";
  switch (notice.status) {
    case "pending":
      return null;
    case "approved":
    case "sending":
      return `Approved${via}. Sending…`;
    case "edited":
      return `Approved with edits${via}. Sending…`;
    case "sent":
      return `Sent (approved${via}).`;
    case "rejected":
      return `Rejected${via}.`;
    case "expired":
      return "Expired: Instagram no longer accepts a reply to this message.";
    case "failed":
      return "This reply wasn't sent. Open the dashboard to see why and try again.";
  }
}

export function sampleNotice(userId: string, timeZone: string): DraftNotice {
  return {
    draftId: "00000000-0000-4000-8000-000000000000",
    userId,
    status: "pending",
    channel: "dm",
    replyType: "dm",
    customer: "@test_customer",
    account: null,
    message: "Hi! Is the blue ceramic mug still available?",
    reply:
      "Hi! Yes, the blue ceramic mug is in stock. Would you like me to share the order link?",
    intent: "availability",
    needsHuman: false,
    reason: null,
    expiresAt: new Date(Date.now() + 23 * 60 * 60 * 1000).toISOString(),
    decidedVia: null,
    error: null,
    timeZone,
  };
}
