import { MessagesSquare, SearchX, Sparkles } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import {
  EmptyState,
  Initial,
  Page,
  PageHeader,
  Skeleton,
} from "@/components/layout/page";
import { RetentionNote } from "@/components/layout/retention-note";
import { SearchBar } from "@/components/layout/search-bar";
import { ReplyCountdown, TimeAgo } from "@/components/live/time-ago";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { customerName } from "@/lib/customer";

import { getUserTimeZone } from "../data";
import {
  getConversations,
  parseConversationFilters,
  type ConversationSummary,
} from "./data";

export const metadata: Metadata = { title: "Conversations" };

export default function ConversationsPage({
  searchParams,
}: PageProps<"/dashboard/conversations">) {
  return (
    <Page>
      <PageHeader
        title="Conversations"
        description="Everyone who has messaged or commented, newest first. Open one to see what was said."
      />
      <Suspense fallback={<Skeleton className="h-96" />}>
        <ConversationList searchParams={searchParams} />
      </Suspense>
      <RetentionNote />
    </Page>
  );
}

async function ConversationList({
  searchParams,
}: {
  searchParams: PageProps<"/dashboard/conversations">["searchParams"];
}) {
  const filters = parseConversationFilters(await searchParams);
  const [conversations, timeZone] = await Promise.all([
    getConversations(filters),
    getUserTimeZone(),
  ]);
  const filtered = Boolean(filters.q || filters.channel);

  return (
    <>
      {(filtered || conversations.length > 0) && (
        <SearchBar
          action="/dashboard/conversations"
          q={filters.q}
          channel={filters.channel}
          placeholder="Find a customer by @username"
          clearHref="/dashboard/conversations"
        />
      )}
      {conversations.length > 0 ? (
        <Card className="gap-0 py-0">
          <ul className="divide-y">
            {conversations.map((c) => (
              <ConversationRow key={c.id} c={c} timeZone={timeZone} />
            ))}
          </ul>
        </Card>
      ) : filtered ? (
        <EmptyState icon={SearchX} title="No customer matches your search">
          Check the spelling, or clear the search to see everyone.
        </EmptyState>
      ) : (
        <EmptyState icon={MessagesSquare} title="No conversations yet">
          When someone messages you or comments on a post, the conversation is
          kept here.
        </EmptyState>
      )}
    </>
  );
}

function ConversationRow({
  c,
  timeZone,
}: {
  c: ConversationSummary;
  timeZone: string;
}) {
  const name = customerName(c.participant_username, c.participant_ig_id);
  return (
    <li>
      <Link
        href={`/dashboard/conversations/${c.id}`}
        className="flex items-center gap-3 px-5 py-3.5 transition-colors hover:bg-muted/50"
      >
        <Initial name={name} />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex items-center gap-2 text-sm">
            <span className="truncate font-medium">{name}</span>
            <span className="text-xs text-muted-foreground">
              {c.channel === "dm" ? "DM" : "Comment"}
            </span>
            {c.last_message_at && (
              <TimeAgo
                iso={c.last_message_at}
                timeZone={timeZone}
                className="ml-auto shrink-0 text-xs text-muted-foreground"
              />
            )}
          </div>
          <div className="flex items-center gap-2 text-sm">
            <p className="min-w-0 flex-1 truncate text-muted-foreground">
              {c.lastText ?? "Photo, video or sticker"}
            </p>
            {c.channel === "dm" &&
              c.waitingForYou > 0 &&
              c.reply_window_ends_at && (
                <span className="hidden shrink-0 text-xs sm:inline">
                  <ReplyCountdown deadline={c.reply_window_ends_at} />
                </span>
              )}
            {c.drafting && (
              <Badge variant="accent">
                <Sparkles aria-hidden />
                Writing
              </Badge>
            )}
            {c.waitingForYou > 0 && <Badge>{c.waitingForYou} to review</Badge>}
          </div>
        </div>
      </Link>
    </li>
  );
}
