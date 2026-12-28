import { MessageCircle, MessagesSquare } from "lucide-react";
import type { Metadata } from "next";
import { io } from "next/cache";
import Link from "next/link";
import { Suspense } from "react";

import { AlreadyRepliedNotice } from "@/components/drafts/already-replied";
import { PendingDraftForm } from "@/components/drafts/pending-draft-form";
import type { DraftStatus } from "@/db/types";
import { Brand } from "@/components/layout/brand";
import { Card, CardContent } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { getLinkSigner } from "@/lib/notifications";
import { createAdminClient } from "@/lib/supabase/admin";
import { draftsAnsweredInInstagram } from "@/server/drafting/answered";
import { parseReviewAction } from "@/server/notifications/links";
import {
  attentionText,
  deadlineText,
  loadDraftNotice,
  noticeTitle,
  replyTarget,
  statusText,
} from "@/server/notifications/notice";

import { decideFromReviewLink } from "./actions";
import { ConfirmDecision } from "./confirm-decision";

export const metadata: Metadata = {
  title: "Review reply",
  robots: { index: false, follow: false },
  // Keeps the token out of the Referer header if a link here is followed.
  referrer: "no-referrer",
};

export default function ReviewPage({
  params,
  searchParams,
}: PageProps<"/review/[token]">) {
  return (
    <div className="flex flex-1 flex-col">
      <header className="mx-auto w-full max-w-2xl px-4 py-5 sm:px-6">
        <Brand href="/dashboard" className="w-fit" />
      </header>
      <main className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-4 pb-16 sm:px-6">
        <Suspense
          fallback={<div className="h-96 animate-pulse rounded-xl bg-muted" />}
        >
          <Review params={params} searchParams={searchParams} />
        </Suspense>
      </main>
    </div>
  );
}

const STATUS_TONES: Partial<Record<DraftStatus, "success" | "warning">> = {
  sent: "success",
  expired: "warning",
  failed: "warning",
};

async function Review({
  params,
  searchParams,
}: Pick<PageProps<"/review/[token]">, "params" | "searchParams">) {
  const [{ token: rawToken }, query] = await Promise.all([
    params,
    searchParams,
  ]);
  const token = decodeURIComponent(rawToken);
  await io();
  const action = parseReviewAction(query.do);
  const draftId = getLinkSigner().verify(token);
  const notice = draftId
    ? await loadDraftNotice(createAdminClient(), draftId)
    : null;

  if (!notice) {
    return (
      <Card>
        <CardContent className="flex flex-col gap-2">
          <h1 className="text-xl font-semibold">This link doesn&apos;t work</h1>
          <p className="text-sm text-muted-foreground">
            It has expired, or the reply was deleted. You can still decide on
            every reply from the{" "}
            <Link
              href="/dashboard/inbox"
              className="underline underline-offset-4"
            >
              inbox
            </Link>
            .
          </p>
        </CardContent>
      </Card>
    );
  }

  const answered =
    notice.status === "pending" &&
    (await draftsAnsweredInInstagram(createAdminClient(), [draftId!])).has(
      draftId!,
    );
  const Icon = notice.channel === "dm" ? MessagesSquare : MessageCircle;
  const attention = attentionText(notice);
  const status = statusText(notice);
  // Once it's handled, the deadline no longer matters.
  const facts = [
    replyTarget(notice),
    status ? null : deadlineText(notice),
  ].filter(Boolean);

  return (
    <Card>
      <CardContent className="flex flex-col gap-4">
        <header className="flex flex-col gap-1">
          <h1 className="flex items-center gap-2 text-xl font-semibold">
            <Icon className="size-5 text-muted-foreground" aria-hidden />
            {noticeTitle(notice)}
          </h1>
          {notice.account && (
            <p className="text-sm text-muted-foreground">To {notice.account}</p>
          )}
        </header>

        <section className="flex flex-col gap-1">
          <h2 className="text-sm font-medium">They wrote</h2>
          <p className="rounded-xl bg-muted px-4 py-3 text-sm whitespace-pre-wrap">
            {notice.message}
          </p>
        </section>

        {attention && <Notice tone="warning">{attention}</Notice>}
        {answered && <AlreadyRepliedNotice />}

        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-medium">
            {status
              ? "The reply"
              : action === "approve"
                ? "Send this reply?"
                : action === "reject"
                  ? "Reject this reply?"
                  : "Suggested reply"}
          </h2>
          {status ? (
            <>
              <p className="rounded-xl bg-muted px-4 py-3 text-sm whitespace-pre-wrap">
                {notice.reply}
              </p>
              <Notice tone={STATUS_TONES[notice.status] ?? "info"}>
                {status}
              </Notice>
            </>
          ) : action === "approve" || action === "reject" ? (
            <ConfirmDecision
              decision={action}
              token={token}
              text={notice.reply}
              editHref={`/review/${encodeURIComponent(token)}?do=edit`}
            />
          ) : (
            <PendingDraftForm
              action={decideFromReviewLink}
              hidden={{ token }}
              text={notice.reply}
              isComment={notice.channel === "comment"}
              autoFocus={action === "edit"}
            />
          )}
        </section>

        <p className="text-xs text-muted-foreground">{facts.join(" · ")}</p>
      </CardContent>
    </Card>
  );
}
