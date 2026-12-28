import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/db/types";
import { serverEnv } from "@/lib/server-env";
import {
  EmailError,
  renderAdminProblemEmail,
  renderDraftEmail,
  renderOwnerProblemEmail,
  renderSignupEmail,
  renderSummaryEmail,
  sendEmail,
  SUMMARY_MAX,
} from "@/server/notifications/email";
import {
  createLinkSigner,
  REVIEW_LINK_TTL_MS,
} from "@/server/notifications/links";
import {
  type DraftNotice,
  loadDraftNotice,
} from "@/server/notifications/notice";
import { type ProblemKind, PROBLEMS } from "@/server/notifications/problems";
import {
  type QuietPeriod,
  quietPeriod,
} from "@/server/notifications/quiet-hours";

import { env } from "./env";

type Db = SupabaseClient<Database>;

export function getEmailConfig() {
  const apiKey = serverEnv.RESEND_API_KEY;
  return apiKey ? { apiKey, from: serverEnv.EMAIL_FROM } : null;
}

export function appUrl(path: string) {
  return new URL(path, env.NEXT_PUBLIC_APP_URL).toString();
}

export function getLinkSigner() {
  return createLinkSigner(serverEnv.TOKEN_ENCRYPTION_KEY);
}

export function reviewUrl(draftId: string, now = new Date()) {
  const token = getLinkSigner().sign(
    draftId,
    new Date(now.getTime() + REVIEW_LINK_TTL_MS),
  );
  return appUrl(`/review/${token}`);
}

export type EmailPlan = {
  on: boolean;
  quiet: QuietPeriod | null;
};

export async function emailPlan(
  db: Db,
  userId: string,
  now = new Date(),
): Promise<EmailPlan> {
  const { data, error } = await db
    .from("settings")
    .select("notify_email, quiet_hours_start, quiet_hours_end, timezone")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error(`Loading notification settings: ${error.message}`);
  return {
    on: Boolean(data?.notify_email && getEmailConfig()),
    quiet: data
      ? quietPeriod(now, {
          start: data.quiet_hours_start,
          end: data.quiet_hours_end,
          timeZone: data.timezone || "UTC",
        })
      : null,
  };
}

export function isRetryableDeliveryError(error: unknown): boolean {
  return error instanceof EmailError ? error.retryable : true;
}

async function ownerEmail(db: Db, userId: string): Promise<string> {
  const { data, error } = await db.auth.admin.getUserById(userId);
  if (error) throw new Error(`Loading the account email: ${error.message}`);
  if (!data.user.email) throw new Error("The account has no email address.");
  return data.user.email;
}

export async function sendDraftEmail(
  db: Db,
  notice: DraftNotice,
  options: { test?: boolean } = {},
): Promise<void> {
  const test = options.test ?? false;
  const config = getEmailConfig();
  if (!config) throw new EmailError("Email isn't set up on this server.", 400);

  const email = renderDraftEmail(notice, {
    review: test ? null : reviewUrl(notice.draftId),
    inbox: appUrl("/dashboard/inbox"),
    settings: appUrl("/dashboard/settings"),
  });
  await sendEmail(config.apiKey, {
    from: config.from,
    to: await ownerEmail(db, notice.userId),
    ...email,
    subject: test ? `Test: ${email.subject}` : email.subject,
    // One email per draft, however often the job retries.
    idempotencyKey: test ? undefined : `draft-${notice.draftId}`,
  });
}

export async function sendQuietHoursSummary(
  db: Db,
  userId: string,
  period: { since: string; until: string },
): Promise<number> {
  const { data, error, count } = await db
    .from("drafts")
    .select("id", { count: "exact" })
    .eq("user_id", userId)
    .eq("status", "pending")
    .gte("created_at", period.since)
    .order("created_at", { ascending: true })
    .limit(SUMMARY_MAX);
  if (error) throw new Error(`Loading waiting replies: ${error.message}`);

  const loaded = await Promise.all(
    data.map((draft) => loadPendingNotice(db, draft.id)),
  );
  const notices = loaded.filter((notice) => notice !== null);
  if (notices.length === 0) return 0;

  const total = Math.max(count ?? 0, notices.length);
  if (total === 1) {
    await sendDraftEmail(db, notices[0]);
    return 1;
  }

  const config = getEmailConfig();
  if (!config) throw new EmailError("Email isn't set up on this server.", 400);
  await sendEmail(config.apiKey, {
    from: config.from,
    to: await ownerEmail(db, userId),
    ...renderSummaryEmail(
      notices.map((notice) => ({ notice, review: reviewUrl(notice.draftId) })),
      total,
      {
        inbox: appUrl("/dashboard/inbox"),
        settings: appUrl("/dashboard/settings"),
      },
    ),
    idempotencyKey: `summary-${userId}-${period.until}`,
  });
  return total;
}

export async function sendOwnerProblemEmail(
  db: Db,
  userId: string,
  kind: ProblemKind,
  key: string,
): Promise<string | null> {
  const problem = PROBLEMS[kind].owner;
  if (!problem) return "Only the admin hears about this kind.";
  const config = getEmailConfig();
  if (!config) throw new EmailError("Email isn't set up on this server.", 400);
  const to = await ownerEmail(db, userId);
  if (to.toLowerCase() === serverEnv.ADMIN_EMAIL?.toLowerCase()) {
    return "The owner is the admin, who gets the detailed email.";
  }
  await sendEmail(config.apiKey, {
    from: config.from,
    to,
    ...renderOwnerProblemEmail(problem, {
      action: appUrl(problem.path),
      settings: appUrl("/dashboard/settings"),
    }),
    idempotencyKey: `problem-${key}`,
  });
  return null;
}

export async function sendAdminProblemEmail(
  db: Db,
  userId: string,
  kind: ProblemKind,
  error: string,
  key: string,
): Promise<string | null> {
  const config = getEmailConfig();
  const to = serverEnv.ADMIN_EMAIL;
  if (!config || !to) return "RESEND_API_KEY or ADMIN_EMAIL isn't set.";
  await sendEmail(config.apiKey, {
    from: config.from,
    to,
    ...renderAdminProblemEmail(kind, {
      account: await ownerEmail(db, userId),
      error,
    }),
    idempotencyKey: `admin-problem-${key}`,
  });
  return null;
}

export async function sendSignupEmail(account: {
  userId: string;
  name: string;
  email: string;
}) {
  const config = getEmailConfig();
  const to = serverEnv.ADMIN_EMAIL;
  if (!config || !to) return;
  await sendEmail(config.apiKey, {
    from: config.from,
    to,
    ...renderSignupEmail({
      name: account.name,
      email: account.email,
      clientsUrl: appUrl("/dashboard/admin/clients"),
    }),
    idempotencyKey: `signup-${account.userId}`,
  });
}

export async function loadPendingNotice(db: Db, draftId: string) {
  const notice = await loadDraftNotice(db, draftId);
  return notice?.status === "pending" ? notice : null;
}
