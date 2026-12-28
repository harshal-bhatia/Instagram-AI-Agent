import { CircleCheck, RotateCcw, Sparkles } from "lucide-react";
import Link from "next/link";

import { AdminDetail } from "@/components/admin/admin-only";
import { ReplyCountdown, TimeAgo } from "@/components/live/time-ago";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import type {
  DecisionSource,
  DraftStatus,
  EventStatus,
  Json,
  ReplyType,
} from "@/db/types";
import { DRAFT_PROBLEM, sendProblem } from "@/lib/friendly-errors";
import { intentLabel } from "@/lib/intents";

import { retryDrafting } from "./actions";
import { FailedSendActions } from "./draft-actions";

type DraftSummary = {
  status: DraftStatus;
  reply_type: ReplyType;
  intent: string | null;
  needs_human: boolean;
  ai_reason: string | null;
  expires_at: string | null;
};

type DraftTechnical = {
  confidence: number | null;
  ai_reason: string | null;
  model: string | null;
  prompt_version: string | null;
  language: string | null;
  knowledge: Json;
};

export function DraftMeta({ draft }: { draft: DraftSummary & DraftTechnical }) {
  const pending = draft.status === "pending";
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Sparkles className="size-4 text-primary" aria-hidden />
        <span className="font-medium">
          {pending ? "Suggested reply" : "Reply"}
        </span>
        {draft.intent && (
          <Badge variant="secondary">{intentLabel(draft.intent)}</Badge>
        )}
        {pending &&
          draft.reply_type !== "comment_reply" &&
          draft.expires_at && (
            <span className="ml-auto text-xs">
              <ReplyCountdown deadline={draft.expires_at} />
            </span>
          )}
      </div>
      {draft.needs_human && pending && (
        <Notice tone="warning">
          <span className="font-medium">Please check this one.</span>{" "}
          {draft.ai_reason || "The AI wasn't sure about its answer."}
        </Notice>
      )}
      <DraftTechnicalDetail draft={draft} />
    </div>
  );
}

function DraftTechnicalDetail({
  draft,
}: {
  draft: DraftSummary & DraftTechnical;
}) {
  // The "please check" box above already shows the reason then.
  const reasonShown = draft.needs_human && draft.status === "pending";
  const knowledge =
    draft.knowledge &&
    typeof draft.knowledge === "object" &&
    !Array.isArray(draft.knowledge)
      ? draft.knowledge
      : {};
  const facts = [
    draft.confidence !== null &&
      `${Math.round(draft.confidence * 100)}% confident`,
    draft.model,
    draft.prompt_version && `prompt ${draft.prompt_version}`,
    draft.language && `language ${draft.language}`,
    typeof knowledge.items === "number" &&
      `${knowledge.items} knowledge entries (${knowledge.mode === "search" ? "smart search" : "all of them"})`,
  ].filter(Boolean);

  return (
    <AdminDetail>
      {facts.join(" · ")}
      {draft.ai_reason && !reasonShown && (
        <p>AI&apos;s note: {draft.ai_reason}</p>
      )}
    </AdminDetail>
  );
}

const REPLY_TYPE_LABELS = {
  dm: "as a DM",
  comment_reply: "publicly under the comment",
  private_reply: "as a private DM",
} as const;

export function StatusLine({
  draft,
  timeZone,
}: {
  draft: {
    id: string;
    status: DraftStatus;
    reply_type: ReplyType;
    decided_via: DecisionSource | null;
    edited_text: string | null;
    sent_at: string | null;
    error: string | null;
  };
  timeZone: string;
}) {
  const how = REPLY_TYPE_LABELS[draft.reply_type];
  const who = draft.decided_via === "auto" ? "automatically" : "by you";

  switch (draft.status) {
    case "approved":
    case "edited":
    case "sending":
      return <p className="text-sm text-muted-foreground">Sending {how}…</p>;
    case "sent":
      return (
        <p className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
          <CircleCheck className="size-4 text-success" aria-hidden />
          Sent {who} {how}
          {draft.edited_text && ", with your edits"}
          {draft.sent_at && (
            <>
              {" · "}
              <TimeAgo iso={draft.sent_at} timeZone={timeZone} />
            </>
          )}
        </p>
      );
    case "failed": {
      const problem = sendProblem(draft.error);
      return (
        <div className="flex flex-col gap-2.5">
          <Notice tone="error">{problem.text}</Notice>
          <div className="flex flex-wrap items-center gap-2">
            {problem.reconnect && (
              <Link
                href="/dashboard/settings#instagram"
                className={buttonVariants({ size: "sm" })}
              >
                Reconnect Instagram
              </Link>
            )}
            <FailedSendActions draftId={draft.id} />
          </div>
          <AdminDetail>{draft.error ?? "No error was saved."}</AdminDetail>
        </div>
      );
    }
    case "rejected":
      return (
        <p className="text-sm text-muted-foreground">
          You rejected this reply, so it wasn&apos;t sent.
        </p>
      );
    case "expired":
      return (
        <p className="text-sm text-muted-foreground">
          Not sent: Instagram only accepts replies for a limited time, and it
          ran out.
        </p>
      );
    default:
      return null;
  }
}

export function DraftFailed({
  eventId,
  reason,
}: {
  eventId: string;
  reason: string | null;
}) {
  return (
    <div className="flex flex-col gap-2.5">
      <Notice tone="error">{DRAFT_PROBLEM}</Notice>
      <form action={retryDrafting}>
        <input type="hidden" name="eventId" value={eventId} />
        <Button type="submit" variant="outline" size="sm">
          <RotateCcw aria-hidden />
          Try again
        </Button>
      </form>
      <AdminDetail>{reason ?? "No error was saved."}</AdminDetail>
    </div>
  );
}

export function ReplyStatusBadge({
  event,
  draft,
}: {
  event: { status: EventStatus };
  draft: { status: DraftStatus; needs_human: boolean } | null;
}) {
  if (!draft) {
    switch (event.status) {
      case "failed":
        return <Badge variant="destructive">No reply yet</Badge>;
      case "ignored":
        return <Badge variant="secondary">No reply needed</Badge>;
      default:
        return (
          <Badge variant="accent">
            <Sparkles aria-hidden />
            Writing
          </Badge>
        );
    }
  }
  switch (draft.status) {
    case "pending":
      return draft.needs_human ? (
        <Badge variant="warning">Please check</Badge>
      ) : (
        <Badge>To review</Badge>
      );
    case "sent":
      return <Badge variant="success">Sent</Badge>;
    case "failed":
      return <Badge variant="destructive">Not sent</Badge>;
    case "rejected":
      return <Badge variant="secondary">Rejected</Badge>;
    case "expired":
      return <Badge variant="secondary">Too late to send</Badge>;
    default:
      return <Badge variant="accent">Sending</Badge>;
  }
}
