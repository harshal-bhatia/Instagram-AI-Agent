import { ArrowLeft, CircleCheck } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";

import { AdminDetail } from "@/components/admin/admin-only";
import { AlreadyRepliedNotice } from "@/components/drafts/already-replied";
import { Initial, Page, Skeleton } from "@/components/layout/page";
import { StreamingReply } from "@/components/live/streaming-reply";
import { ReplyCountdown, TimeAgo } from "@/components/live/time-ago";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { customerName } from "@/lib/customer";
import { STOPPED_REASON } from "@/server/stopped-senders";

import { AutoRefresh } from "../../auto-refresh";
import { getUserTimeZone } from "../../data";
import { PendingDraftActions } from "../../inbox/draft-actions";
import { DraftFailed, DraftMeta, StatusLine } from "../../inbox/draft-parts";
import {
  getConversation,
  type OwnerReplyItem,
  type ThreadMessage,
} from "../data";
import { SenderMenu } from "./sender-menu";

export const metadata: Metadata = { title: "Conversation" };

export default function ConversationPage({
  params,
}: PageProps<"/dashboard/conversations/[id]">) {
  return (
    <Page>
      <Link
        href="/dashboard/conversations"
        className="flex items-center gap-1.5 self-start text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden />
        All conversations
      </Link>
      <Suspense fallback={<Skeleton className="h-96" />}>
        <Thread params={params} />
      </Suspense>
    </Page>
  );
}

async function Thread({
  params,
}: {
  params: PageProps<"/dashboard/conversations/[id]">["params"];
}) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();

  const [thread, timeZone] = await Promise.all([
    getConversation(id),
    getUserTimeZone(),
  ]);
  if (!thread) notFound();
  const { conversation, messages, stopped, ownerReplies } = thread;

  const name = customerName(
    conversation.participant_username,
    conversation.participant_ig_id,
  );
  const busy = messages.some(
    (m) =>
      m.status === "received" ||
      m.status === "processing" ||
      ["approved", "edited", "sending"].includes(m.draft?.status ?? ""),
  );

  return (
    <>
      <AutoRefresh active={busy} />
      <header className="flex items-center gap-3 border-b pb-5">
        <Initial name={name} />
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex min-w-0 items-center gap-2">
            <h1 className="truncate text-xl font-semibold">{name}</h1>
            {stopped && (
              <Badge variant="secondary" className="hidden sm:inline-flex">
                Replies off
              </Badge>
            )}
          </div>
          <p className="text-sm text-muted-foreground">
            {conversation.channel === "dm"
              ? "Direct messages"
              : "Comments on one of your posts. Replies are public unless you choose a private DM."}
          </p>
          {stopped && (
            <Badge variant="secondary" className="mt-1.5 sm:hidden">
              Replies off
            </Badge>
          )}
        </div>
        {conversation.channel === "dm" && conversation.reply_window_ends_at && (
          <span className="shrink-0 text-sm">
            <ReplyCountdown deadline={conversation.reply_window_ends_at} />
          </span>
        )}
        <SenderMenu
          conversationId={conversation.id}
          name={name}
          stopped={stopped}
        />
      </header>
      <AdminDetail>
        Instagram ID {conversation.participant_ig_id}
        {conversation.media_id && ` · post ${conversation.media_id}`}
      </AdminDetail>

      <ol className="flex flex-col gap-5" aria-label="Messages">
        {timeline(messages, ownerReplies).map((item) =>
          item.kind === "message" ? (
            <li key={item.message.id} className="flex flex-col gap-3">
              <CustomerBubble message={item.message} timeZone={timeZone} />
              <ReplyPart message={item.message} timeZone={timeZone} />
            </li>
          ) : (
            <li key={item.reply.id} className="flex flex-col">
              <OwnerBubble reply={item.reply} timeZone={timeZone} />
            </li>
          ),
        )}
      </ol>
    </>
  );
}

function timeline(messages: ThreadMessage[], ownerReplies: OwnerReplyItem[]) {
  return [
    ...messages.map((message) => ({
      kind: "message" as const,
      at: message.received_at,
      message,
    })),
    ...ownerReplies.map((reply) => ({
      kind: "owner" as const,
      at: reply.sent_at,
      reply,
    })),
  ].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

function OwnerBubble({
  reply,
  timeZone,
}: {
  reply: OwnerReplyItem;
  timeZone: string;
}) {
  return (
    <div className="flex max-w-[85%] flex-col items-end gap-1 self-end">
      <p className="w-fit max-w-full rounded-2xl rounded-br-sm bg-primary px-3.5 py-2 text-sm break-words whitespace-pre-line text-primary-foreground">
        {reply.text ?? <em>Photo, video or sticker</em>}
      </p>
      <p className="flex flex-wrap items-center gap-1.5 px-1 text-sm text-muted-foreground">
        <CircleCheck className="size-4 text-success" aria-hidden />
        {reply.via === "app"
          ? "Your private reply to their comment"
          : "Sent by you in the Instagram app"}
        {" · "}
        <TimeAgo iso={reply.sent_at} timeZone={timeZone} />
      </p>
    </div>
  );
}

function CustomerBubble({
  message,
  timeZone,
}: {
  message: ThreadMessage;
  timeZone: string;
}) {
  return (
    <div className="flex max-w-[85%] flex-col gap-1 self-start">
      <p className="w-fit max-w-full rounded-2xl rounded-bl-sm border bg-card px-3.5 py-2 text-sm break-words whitespace-pre-line">
        {message.text ?? <em>Photo, video or sticker</em>}
      </p>
      <TimeAgo
        iso={message.received_at}
        timeZone={timeZone}
        className="px-1 text-xs text-muted-foreground"
      />
    </div>
  );
}

function ReplyPart({
  message,
  timeZone,
}: {
  message: ThreadMessage;
  timeZone: string;
}) {
  const { draft } = message;

  if (!draft) {
    if (message.status === "received" || message.status === "processing") {
      return (
        <div className="max-w-[85%] self-end">
          <StreamingReply eventId={message.id} status={message.status} />
        </div>
      );
    }
    if (message.status === "failed") {
      return (
        <div className="w-full max-w-[85%] self-end">
          <DraftFailed eventId={message.id} reason={message.status_reason} />
        </div>
      );
    }
    return (
      <p className="self-end text-xs text-muted-foreground">
        {message.status_reason === STOPPED_REASON
          ? "Not replied: you stopped replying to this account."
          : `No reply needed${message.status_reason ? `: ${message.status_reason}` : ""}`}
      </p>
    );
  }

  if (draft.status === "pending") {
    return (
      <Card className="w-full max-w-[85%] self-end">
        <CardContent className="flex flex-col gap-3">
          <DraftMeta draft={draft} />
          {message.answeredInInstagram && <AlreadyRepliedNotice />}
          <PendingDraftActions
            draftId={draft.id}
            text={draft.text}
            isComment={draft.reply_type !== "dm"}
          />
        </CardContent>
      </Card>
    );
  }

  const shown = ["approved", "edited", "sending", "sent", "failed"].includes(
    draft.status,
  );
  return (
    <div className="flex max-w-[85%] flex-col items-end gap-1 self-end">
      {shown && (
        <p
          className={`w-fit max-w-full rounded-2xl rounded-br-sm px-3.5 py-2 text-sm break-words whitespace-pre-line ${
            draft.status === "sent"
              ? "bg-primary text-primary-foreground"
              : "border border-dashed"
          }`}
        >
          {draft.edited_text ?? draft.text}
        </p>
      )}
      <div className="px-1 text-xs">
        <StatusLine draft={draft} timeZone={timeZone} />
      </div>
    </div>
  );
}
