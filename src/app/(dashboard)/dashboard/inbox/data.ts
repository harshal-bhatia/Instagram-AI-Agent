import "server-only";

import { cache } from "react";

import type { Channel, DraftStatus } from "@/db/types";
import { getCurrentUser } from "@/lib/auth/dal";
import { searchPattern } from "@/lib/search";
import { retentionCutoff } from "@/lib/retention";
import { draftsAnsweredInInstagram } from "@/server/drafting/answered";
import { createClient } from "@/lib/supabase/server";

export const VIEWS = {
  review: {
    label: "To review",
    statuses: ["pending", "failed"] satisfies DraftStatus[],
  },
  sent: {
    label: "Sent",
    statuses: ["approved", "edited", "sending", "sent"] satisfies DraftStatus[],
  },
  closed: {
    label: "Not sent",
    statuses: ["rejected", "expired"] satisfies DraftStatus[],
  },
} as const;

export type View = keyof typeof VIEWS;

export type InboxFilters = {
  view: View;
  q: string;
  channel: Channel | null;
};

type SearchParams = Record<string, string | string[] | undefined>;

const first = (value: string | string[] | undefined) =>
  (Array.isArray(value) ? value[0] : value) ?? "";

export function parseFilters(params: SearchParams): InboxFilters {
  const view = first(params.view);
  const channel = first(params.channel);
  return {
    view: view === "sent" || view === "closed" ? view : "review",
    q: first(params.q).trim().slice(0, 100),
    channel: channel === "dm" || channel === "comment" ? channel : null,
  };
}

export function inboxHref(filters: Partial<InboxFilters>) {
  const params = new URLSearchParams();
  if (filters.view && filters.view !== "review")
    params.set("view", filters.view);
  if (filters.q) params.set("q", filters.q);
  if (filters.channel) params.set("channel", filters.channel);
  const query = params.toString();
  return query ? `/dashboard/inbox?${query}` : "/dashboard/inbox";
}

const IN_PROGRESS_WINDOW_MS = 60 * 60 * 1000;

const EVENT_COLUMNS =
  "id, conversation_id, channel, sender_username, sender_ig_id, text, received_at, parent_comment_id, status, status_reason";

export async function getInbox(filters: InboxFilters) {
  const user = await getCurrentUser();
  const supabase = await createClient();
  const { view } = filters;
  const cutoff = retentionCutoff();

  const pattern = searchPattern(filters.q);
  let matchingIds: string[] | null = null;
  if (pattern || filters.channel) {
    let query = supabase
      .from("events")
      .select("id")
      .eq("user_id", user.id)
      .gte("received_at", cutoff)
      .order("received_at", { ascending: false })
      .limit(300);
    if (filters.channel) query = query.eq("channel", filters.channel);
    if (pattern) {
      query = query.or(
        // Quoted, so dots or colons in the search can't be read as syntax.
        `text.ilike."${pattern}",sender_username.ilike."${pattern}"`,
      );
    }
    const { data, error } = await query;
    if (error) throw new Error(`Searching messages: ${error.message}`);
    matchingIds = data.map((e) => e.id);
  }
  const noMatches = matchingIds !== null && matchingIds.length === 0;

  const countDrafts = (statuses: readonly DraftStatus[]) => {
    let query = supabase
      .from("drafts")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id)
      .gte("created_at", cutoff)
      .in("status", [...statuses]);
    if (matchingIds) query = query.in("event_id", matchingIds);
    return query;
  };

  let draftsQuery = supabase
    .from("drafts")
    .select(
      "id, event_id, reply_type, text, edited_text, intent, confidence, needs_human, ai_reason, status, expires_at, decided_via, decided_at, sent_at, error, created_at, model, prompt_version, language, knowledge",
    )
    .eq("user_id", user.id)
    .gte("created_at", cutoff)
    .in("status", [...VIEWS[view].statuses])
    .order("created_at", { ascending: false })
    .limit(50);
  if (matchingIds) draftsQuery = draftsQuery.in("event_id", matchingIds);

  const views = Object.keys(VIEWS) as View[];
  const [drafts, ...counts] = noMatches
    ? [{ data: [], error: null }, ...views.map(() => ({ count: 0 }))]
    : await Promise.all([
        draftsQuery,
        ...views.map((key) =>
          countDrafts(key === "review" ? ["pending"] : VIEWS[key].statuses),
        ),
      ]);
  if (drafts.error)
    throw new Error(`Loading the inbox: ${drafts.error.message}`);

  const waitingQuery = () => {
    let query = supabase
      .from("events")
      .select(EVENT_COLUMNS)
      .eq("user_id", user.id)
      .gte("received_at", cutoff)
      .order("received_at", { ascending: false })
      .limit(20);
    if (matchingIds) query = query.in("id", matchingIds);
    return query;
  };
  const since = new Date(Date.now() - IN_PROGRESS_WINDOW_MS).toISOString();
  const showWaiting = view === "review" && !noMatches;
  const none = Promise.resolve({ data: [], error: null });

  const eventIds = drafts.data.map((d) => d.event_id);
  const [events, inProgress, failedEvents] = await Promise.all([
    eventIds.length
      ? supabase.from("events").select(EVENT_COLUMNS).in("id", eventIds)
      : none,
    showWaiting
      ? waitingQuery()
          .in("status", ["received", "processing"])
          .gte("received_at", since)
      : none,
    showWaiting ? waitingQuery().eq("status", "failed") : none,
  ]);
  if (events.error)
    throw new Error(`Loading messages: ${events.error.message}`);
  if (inProgress.error) {
    throw new Error(`Loading messages: ${inProgress.error.message}`);
  }
  if (failedEvents.error) {
    throw new Error(`Loading messages: ${failedEvents.error.message}`);
  }

  const eventById = new Map(events.data.map((e) => [e.id, e]));
  // Waiting drafts the owner has already answered in the Instagram app.
  const answered = await draftsAnsweredInInstagram(
    supabase,
    drafts.data.filter((d) => d.status === "pending").map((d) => d.id),
  );
  const items = drafts.data.flatMap((draft) => {
    const event = eventById.get(draft.event_id);
    return event
      ? [{ ...draft, event, answeredInInstagram: answered.has(draft.id) }]
      : [];
  });

  const countByView = Object.fromEntries(
    views.map((key, i) => [key, counts[i]?.count ?? 0]),
  ) as Record<View, number>;

  return {
    items,
    inProgress: inProgress.data,
    failedEvents: failedEvents.data,
    counts: countByView,
    filtered: matchingIds !== null,
    busy:
      inProgress.data.length > 0 ||
      items.some((d) => ["approved", "edited", "sending"].includes(d.status)),
  };
}

export type InboxItem = Awaited<ReturnType<typeof getInbox>>["items"][number];
export type InboxEvent = InboxItem["event"];

export const countPendingDrafts = cache(async () => {
  const user = await getCurrentUser();
  const supabase = await createClient();
  const { count, error } = await supabase
    .from("drafts")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id)
    .eq("status", "pending");
  if (error) return 0;
  return count ?? 0;
});
