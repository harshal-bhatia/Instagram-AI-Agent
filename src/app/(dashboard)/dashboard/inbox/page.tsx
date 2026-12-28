import { Inbox, SearchX } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import {
  EmptyState,
  Initial,
  Page,
  PageHeader,
  Skeleton,
  TabLinks,
} from "@/components/layout/page";
import { RetentionNote } from "@/components/layout/retention-note";
import { AlreadyRepliedNotice } from "@/components/drafts/already-replied";
import { SearchBar } from "@/components/layout/search-bar";
import { StreamingReply } from "@/components/live/streaming-reply";
import { TimeAgo } from "@/components/live/time-ago";
import { Card, CardContent } from "@/components/ui/card";
import { customerName } from "@/lib/customer";

import { AutoRefresh } from "../auto-refresh";
import { getUserTimeZone } from "../data";
import { PendingDraftActions } from "./draft-actions";
import { DraftFailed, DraftMeta, StatusLine } from "./draft-parts";
import {
  getInbox,
  inboxHref,
  parseFilters,
  VIEWS,
  type InboxEvent,
  type InboxItem,
  type View,
} from "./data";

export const metadata: Metadata = { title: "Inbox" };

export default function InboxPage({
  searchParams,
}: PageProps<"/dashboard/inbox">) {
  return (
    <Page>
      <PageHeader
        title="Inbox"
        description="Check each suggested reply, change it if you like, then send it."
      />
      <Suspense fallback={<Skeleton className="h-96" />}>
        <InboxContent searchParams={searchParams} />
      </Suspense>
      <RetentionNote />
    </Page>
  );
}

async function InboxContent({
  searchParams,
}: {
  searchParams: PageProps<"/dashboard/inbox">["searchParams"];
}) {
  const filters = parseFilters(await searchParams);
  const [inbox, timeZone] = await Promise.all([
    getInbox(filters),
    getUserTimeZone(),
  ]);
  const { view } = filters;
  const empty =
    inbox.items.length === 0 &&
    inbox.inProgress.length === 0 &&
    inbox.failedEvents.length === 0;

  return (
    <>
      <AutoRefresh active={inbox.busy} />
      <TabLinks
        label="Inbox views"
        tabs={(Object.keys(VIEWS) as View[]).map((key) => ({
          label: VIEWS[key].label,
          href: inboxHref({ ...filters, view: key }),
          active: key === view,
          count: inbox.counts[key],
          highlight: key === "review",
        }))}
      />
      <SearchBar
        action="/dashboard/inbox"
        q={filters.q}
        channel={filters.channel}
        placeholder="Search messages or @username"
        clearHref={inboxHref({ view })}
        hidden={view !== "review" ? { view } : undefined}
      />

      {empty ? (
        <EmptyInbox view={view} filtered={inbox.filtered} />
      ) : (
        <div className="flex flex-col gap-4">
          {inbox.inProgress.map((event) => (
            <MessageCard key={event.id} event={event} timeZone={timeZone}>
              <StreamingReply
                eventId={event.id}
                status={
                  event.status === "processing" ? "processing" : "received"
                }
              />
            </MessageCard>
          ))}
          {inbox.failedEvents.map((event) => (
            <MessageCard key={event.id} event={event} timeZone={timeZone}>
              <DraftFailed eventId={event.id} reason={event.status_reason} />
            </MessageCard>
          ))}
          {inbox.items.map((item) => (
            <DraftCard key={item.id} item={item} timeZone={timeZone} />
          ))}
        </div>
      )}
    </>
  );
}

function EmptyInbox({ view, filtered }: { view: View; filtered: boolean }) {
  if (filtered) {
    return (
      <EmptyState icon={SearchX} title="Nothing matches your search">
        Try fewer words, or clear the search to see everything.
      </EmptyState>
    );
  }
  if (view === "review") {
    return (
      <EmptyState icon={Inbox} title="You're all caught up">
        When a customer messages or comments, the suggested reply appears here
        for you to check.
      </EmptyState>
    );
  }
  return (
    <EmptyState icon={Inbox} title="Nothing here yet">
      {view === "sent"
        ? "Replies you send, and ones sent automatically, are listed here."
        : "Replies you reject, or that ran out of time, are listed here."}
    </EmptyState>
  );
}

function MessageCard({
  event,
  timeZone,
  children,
}: {
  event: InboxEvent;
  timeZone: string;
  children: React.ReactNode;
}) {
  const name = customerName(event.sender_username, event.sender_ig_id);
  return (
    <Card>
      <CardContent className="flex flex-col gap-4">
        <div className="flex gap-3">
          <Initial name={name} />
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
              {event.conversation_id ? (
                <Link
                  href={`/dashboard/conversations/${event.conversation_id}`}
                  className="font-medium hover:underline"
                  title="See the whole conversation"
                >
                  {name}
                </Link>
              ) : (
                <span className="font-medium">{name}</span>
              )}
              <span className="text-muted-foreground">
                {event.channel === "dm"
                  ? "sent a message"
                  : "commented on a post"}
              </span>
              <TimeAgo
                iso={event.received_at}
                timeZone={timeZone}
                className="ml-auto text-xs text-muted-foreground"
              />
            </div>
            <p className="w-fit max-w-full rounded-2xl rounded-tl-sm bg-muted px-3.5 py-2 text-sm break-words whitespace-pre-line">
              {event.text ?? <em>Photo, video or sticker</em>}
            </p>
          </div>
        </div>
        <div className="flex flex-col gap-3 sm:pl-12">{children}</div>
      </CardContent>
    </Card>
  );
}

function DraftCard({ item, timeZone }: { item: InboxItem; timeZone: string }) {
  return (
    <MessageCard event={item.event} timeZone={timeZone}>
      <DraftMeta draft={item} />
      {item.status === "pending" ? (
        <>
          {item.answeredInInstagram && <AlreadyRepliedNotice />}
          <PendingDraftActions
            draftId={item.id}
            text={item.text}
            isComment={item.reply_type !== "dm"}
          />
        </>
      ) : (
        <>
          <p className="w-fit max-w-full rounded-2xl rounded-tr-sm bg-accent px-3.5 py-2 text-sm break-words whitespace-pre-line text-accent-foreground">
            {item.edited_text ?? item.text}
          </p>
          <StatusLine draft={item} timeZone={timeZone} />
        </>
      )}
    </MessageCard>
  );
}
