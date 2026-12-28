import { REVIEW_ACTIONS, type ReviewAction, reviewActionUrl } from "./links";
import {
  attentionText,
  deadlineText,
  type DraftNotice,
  noticeTitle,
  replyTarget,
  truncate,
} from "./notice";
import { type OwnerProblem, type ProblemKind, PROBLEMS } from "./problems";

export class EmailError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "EmailError";
  }

  get retryable() {
    return this.status === 429 || this.status >= 500;
  }
}

export type Email = {
  from: string;
  to: string;
  subject: string;
  html: string;
  text: string;
  idempotencyKey?: string;
};

export async function sendEmail(
  apiKey: string,
  email: Email,
  fetchImpl: typeof fetch = fetch,
): Promise<{ id: string }> {
  const response = await fetchImpl("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      ...(email.idempotencyKey && { "Idempotency-Key": email.idempotencyKey }),
    },
    body: JSON.stringify({
      from: email.from,
      to: [email.to],
      subject: email.subject,
      html: email.html,
      text: email.text,
    }),
  });
  const body = (await response.json().catch(() => ({}))) as {
    id?: string;
    message?: string;
  };
  if (!response.ok || !body.id) {
    throw new EmailError(
      `Resend: ${body.message ?? `HTTP ${response.status}`}`,
      response.status,
    );
  }
  return { id: body.id };
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

const htmlLines = (text: string) => escapeHtml(text).replaceAll("\n", "<br>");

export type EmailLinks = {
  review: string | null;
  inbox: string;
  settings: string;
};

const BUTTONS: Record<ReviewAction, { label: string; style: string }> = {
  approve: {
    label: "Approve",
    style: "background:#006567;color:#ffffff;border:1px solid #006567",
  },
  edit: {
    label: "Edit",
    style: "background:#ffffff;color:#18181b;border:1px solid #d4d4d8",
  },
  reject: {
    label: "Reject",
    style: "background:#ffffff;color:#b91c1c;border:1px solid #fca5a5",
  },
};

const quote = (body: string) =>
  `<div style="margin:4px 0 16px;padding:12px 14px;border-left:3px solid #d4d4d8;background:#fafafa;border-radius:4px;white-space:normal">${htmlLines(body)}</div>`;

const button = (b: { label: string; href: string; style: string }) =>
  `<a href="${escapeHtml(b.href)}" style="display:inline-block;margin:0 8px 8px 0;padding:10px 18px;text-decoration:none;border-radius:8px;font-weight:600;${b.style}">${escapeHtml(b.label)}</a>`;

function page(parts: {
  title: string;
  body: string;
  note: string;
  settings?: string;
}): string {
  return `<!doctype html>
<html><body style="margin:0;padding:24px;background:#f4f4f5;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#18181b;font-size:15px;line-height:1.5">
<div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;padding:24px">
<p style="margin:0 0 4px;font-size:18px;font-weight:600">${escapeHtml(parts.title)}</p>
${parts.body}
</div>
<p style="max-width:560px;margin:16px auto 0;color:#a1a1aa;font-size:12px;text-align:center">${escapeHtml(parts.note)}${parts.settings ? `<br><a href="${escapeHtml(parts.settings)}" style="color:#a1a1aa">Notification settings</a>` : ""}</p>
</body></html>`;
}

export function renderDraftEmail(
  notice: DraftNotice,
  links: EmailLinks,
): Pick<Email, "subject" | "html" | "text"> {
  const title = noticeTitle(notice);
  const message = truncate(notice.message, 1500);
  const attention = attentionText(notice);
  const deadline = deadlineText(notice);
  const facts = [replyTarget(notice), deadline].filter(Boolean).join(" · ");
  const subject = `${attention ? "Needs you: " : ""}${title}: "${truncate(notice.message, 60)}"`;
  const { review } = links;
  const buttons = REVIEW_ACTIONS.map((action) => ({
    ...BUTTONS[action],
    href: review ? reviewActionUrl(review, action) : links.inbox,
  }));
  const note = review
    ? "The buttons work without signing in, for this reply only. Don't forward this email."
    : "This is a test, so the buttons just open your inbox.";

  const text = [
    `${title}${notice.account ? ` (${notice.account})` : ""}`,
    "",
    "They wrote:",
    message,
    "",
    "Suggested reply:",
    notice.reply,
    "",
    attention,
    facts,
    "",
    ...buttons.map(({ label, href }) => `${label}: ${href}`),
    "",
    `Open the inbox: ${links.inbox}`,
    note,
    "",
    `Turn these emails off in Settings: ${links.settings}`,
  ]
    .filter((line) => line !== null)
    .join("\n");

  const body = `${notice.account ? `<p style="margin:0 0 16px;color:#71717a;font-size:13px">To ${escapeHtml(notice.account)}</p>` : ""}
<p style="margin:16px 0 0;font-weight:600">They wrote</p>
${quote(message)}
<p style="margin:0;font-weight:600">Suggested reply</p>
${quote(notice.reply)}
${attention ? `<p style="margin:0 0 12px;padding:10px 12px;background:#fef3c7;border-radius:6px;color:#92400e">${escapeHtml(attention)}</p>` : ""}
<p style="margin:0 0 20px;color:#71717a;font-size:13px">${escapeHtml(facts)}</p>
${buttons.map(button).join("\n")}
<p style="margin:8px 0 0;font-size:13px"><a href="${escapeHtml(links.inbox)}" style="color:#52525b">Open the inbox instead</a></p>`;

  return {
    subject,
    html: page({ title, body, note, settings: links.settings }),
    text,
  };
}

export const SUMMARY_MAX = 10;

export function renderSummaryEmail(
  items: { notice: DraftNotice; review: string }[],
  total: number,
  links: Pick<EmailLinks, "inbox" | "settings">,
): Pick<Email, "subject" | "html" | "text"> {
  const title = `${total} replies are waiting for you`;
  const note =
    "These came in during your quiet hours. The Review links work without signing in. Don't forward this email.";
  const more = total - items.length;
  const moreText = more > 0 ? `And ${more} more in your inbox.` : null;

  const rows = items.map(({ notice, review }) => ({
    review,
    title: `${notice.needsHuman ? "Needs you: " : ""}${noticeTitle(notice)}`,
    message: truncate(notice.message, 200),
    reply: truncate(notice.reply, 200),
    deadline: deadlineText(notice),
  }));

  const text = [
    title,
    ...rows.flatMap((row) => [
      "",
      row.title,
      `They wrote: ${row.message}`,
      `Suggested reply: ${row.reply}`,
      row.deadline,
      `Review: ${row.review}`,
    ]),
    "",
    moreText,
    `Open the inbox: ${links.inbox}`,
    note,
    "",
    `Change quiet hours in Settings: ${links.settings}`,
  ]
    .filter((line) => line !== null)
    .join("\n");

  const body = `${rows
    .map(
      (
        row,
      ) => `<div style="margin:16px 0 0;padding:16px 0 0;border-top:1px solid #e4e4e7">
<p style="margin:0 0 6px;font-weight:600">${escapeHtml(row.title)}</p>
<p style="margin:0 0 6px"><span style="color:#71717a">They wrote:</span> ${htmlLines(row.message)}</p>
<p style="margin:0 0 6px"><span style="color:#71717a">Suggested reply:</span> ${htmlLines(row.reply)}</p>
<p style="margin:0;font-size:13px;color:#71717a">${row.deadline ? `${escapeHtml(row.deadline)} · ` : ""}<a href="${escapeHtml(row.review)}" style="color:#006567;font-weight:600">Review</a></p>
</div>`,
    )
    .join("\n")}
${moreText ? `<p style="margin:16px 0 0">${moreText}</p>` : ""}
<p style="margin:20px 0 0">${button({ label: "Open the inbox", href: links.inbox, style: BUTTONS.approve.style })}</p>`;

  return {
    subject: title,
    html: page({ title, body, note, settings: links.settings }),
    text,
  };
}

const PROBLEM_NOTE = "You get at most one email about this every few hours.";

export function renderOwnerProblemEmail(
  problem: OwnerProblem,
  links: { action: string; settings: string },
): Pick<Email, "subject" | "html" | "text"> {
  return {
    subject: problem.title,
    text: [
      problem.title,
      "",
      problem.text,
      "",
      `${problem.button}: ${links.action}`,
      "",
      PROBLEM_NOTE,
      `Turn these emails off in Settings: ${links.settings}`,
    ].join("\n"),
    html: page({
      title: problem.title,
      body: `<p style="margin:12px 0">${escapeHtml(problem.text)}</p>
${button({ label: problem.button, href: links.action, style: BUTTONS.approve.style })}`,
      note: PROBLEM_NOTE,
      settings: links.settings,
    }),
  };
}

export function renderAdminProblemEmail(
  kind: ProblemKind,
  problem: { account: string; error: string },
): Pick<Email, "subject" | "html" | "text"> {
  const { title, text } = PROBLEMS[kind].admin;
  const error = truncate(problem.error, 500) || "No error message.";
  const note = `${PROBLEM_NOTE} Sent to the app's admin (ADMIN_EMAIL) only.`;
  return {
    subject: `[Admin] ${title}: ${problem.account}`,
    text: [
      title,
      `Account: ${problem.account}`,
      "",
      text,
      "",
      `Error: ${error}`,
      "",
      note,
    ].join("\n"),
    html: page({
      title,
      body: `<p style="margin:0 0 12px;color:#71717a;font-size:13px">Account: ${escapeHtml(problem.account)}</p>
<p style="margin:12px 0">${escapeHtml(text)}</p>
<p style="margin:0 0 4px;font-weight:600">Error</p>
${quote(error)}`,
      note,
    }),
  };
}

export function renderSignupEmail(account: {
  name: string;
  email: string;
  clientsUrl: string;
}): Pick<Email, "subject" | "html" | "text"> {
  const who = `${account.name} (${account.email})`;
  const title = "New sign-up waiting for approval";
  const text = "No AI replies run for this account until you approve it.";
  return {
    subject: `[Admin] ${title}: ${account.email}`,
    text: [
      title,
      who,
      "",
      text,
      "",
      `Approve or ignore: ${account.clientsUrl}`,
    ].join("\n"),
    html: page({
      title,
      body: `<p style="margin:0 0 12px">${escapeHtml(who)}</p>
<p style="margin:12px 0">${escapeHtml(text)}</p>
<p style="margin:20px 0 0">${button({ label: "Open Clients", href: account.clientsUrl, style: BUTTONS.approve.style })}</p>`,
      note: "Sent to the app's admin (ADMIN_EMAIL) only.",
    }),
  };
}
