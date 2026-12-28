import { MessagesSquare } from "lucide-react";
import Link from "next/link";

import { AdminDetail } from "@/components/admin/admin-only";
import { EmptyState, Initial } from "@/components/layout/page";
import { StreamingReply } from "@/components/live/streaming-reply";
import { TimeAgo } from "@/components/live/time-ago";
import { Card } from "@/components/ui/card";
import { Notice } from "@/components/ui/notice";
import { customerName } from "@/lib/customer";

import { AutoRefresh } from "./auto-refresh";
import {
  getRecentEvents,
  getUserTimeZone,
  summarizeWaiting,
  type RecentEvent,
} from "./data";
import { ReplyStatusBadge } from "./inbox/draft-parts";

export async function RecentEventsCard() {
  const [events, timeZone] = await Promise.all([
    getRecentEvents(),
    getUserTimeZone(),
  ]);
  const { recentlyWaiting, stuck } = summarizeWaiting(events);

  return (
    <section aria-labelledby="latest-messages" className="flex flex-col gap-3">
      <AutoRefresh active={recentlyWaiting} />
      <div className="flex items-center justify-between">
        <h2 id="latest-messages" className="font-semibold">
          Latest messages
        </h2>
        {events.length > 0 && (
          <Link
            href="/dashboard/conversations"
            className="text-sm text-primary underline-offset-4 hover:underline"
          >
            See all
          </Link>
        )}
      </div>
      {stuck && (
        <>
          <Notice tone="warning">
            Some replies are taking longer than usual. They&apos;ll appear here
            on their own.
          </Notice>
          <AdminDetail>
            Messages have waited over 2 minutes for the drafting job. Check that
            Inngest is running (locally: npm run dev:inngest).
          </AdminDetail>
        </>
      )}
      {events.length === 0 ? (
        <EmptyState icon={MessagesSquare} title="No messages yet">
          New DMs and comments appear here as they arrive, each with a suggested
          reply.
        </EmptyState>
      ) : (
        <Card className="gap-0 py-0">
          <ul className="divide-y">
            {events.map((event) => (
              <EventRow key={event.id} event={event} timeZone={timeZone} />
            ))}
          </ul>
        </Card>
      )}
    </section>
  );
}

function EventRow({
  event,
  timeZone,
}: {
  event: RecentEvent;
  timeZone: string;
}) {
  const name = customerName(event.sender_username, event.sender_ig_id);
  const writing =
    !event.draft &&
    (event.status === "received" || event.status === "processing");

  return (
    <li className="relative flex gap-3 px-5 py-3.5 transition-colors hover:bg-muted/50">
      <Initial name={name} />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5 text-sm">
        <div className="flex items-center gap-2">
          {event.conversation_id ? (
            // Covers the row, so all of it can be clicked.
            <Link
              href={`/dashboard/conversations/${event.conversation_id}`}
              className="truncate font-medium after:absolute after:inset-0"
            >
              {name}
            </Link>
          ) : (
            <span className="truncate font-medium">{name}</span>
          )}
          <span className="text-xs text-muted-foreground">
            {event.channel === "dm" ? "DM" : "Comment"}
          </span>
          <TimeAgo
            iso={event.received_at}
            timeZone={timeZone}
            className="ml-auto shrink-0 text-xs text-muted-foreground"
          />
        </div>
        <div className="flex items-center gap-3">
          <p className="min-w-0 flex-1 truncate text-muted-foreground">
            {event.text ?? "Photo, video or sticker"}
          </p>
          <ReplyStatusBadge event={event} draft={event.draft} />
        </div>
        {writing && (
          <div className="pt-1.5">
            <StreamingReply
              eventId={event.id}
              status={event.status === "processing" ? "processing" : "received"}
            />
          </div>
        )}
      </div>
    </li>
  );
}
