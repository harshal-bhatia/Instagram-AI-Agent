import "server-only";

import { cache } from "react";

import { getCurrentUser } from "@/lib/auth/dal";
import { retentionCutoff } from "@/lib/retention";
import { createClient } from "@/lib/supabase/server";
import { DEFAULT_TIME_ZONE, isValidTimeZone } from "@/lib/time";

export const getUserTimeZone = cache(async (): Promise<string> => {
  const user = await getCurrentUser();
  const supabase = await createClient();
  const { data } = await supabase
    .from("settings")
    .select("timezone")
    .eq("user_id", user.id)
    .maybeSingle();
  const zone = data?.timezone;
  return zone && isValidTimeZone(zone) ? zone : DEFAULT_TIME_ZONE;
});

export async function getActiveInstagramAccount() {
  const user = await getCurrentUser();
  const supabase = await createClient();
  // List columns explicitly: the access token column isn't readable here.
  const { data, error } = await supabase
    .from("ig_accounts")
    .select(
      "id, ig_user_id, username, display_name, status, token_expires_at, connected_at, is_test",
    )
    .eq("user_id", user.id)
    .neq("status", "disconnected")
    .order("is_test", { ascending: true })
    .order("connected_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`Loading the Instagram account: ${error.message}`);
  return data;
}

export type ActiveInstagramAccount = NonNullable<
  Awaited<ReturnType<typeof getActiveInstagramAccount>>
>;

export async function getRecentEvents(limit = 6) {
  await getCurrentUser();
  const supabase = await createClient();
  const { data: events, error } = await supabase
    .from("events")
    .select(
      "id, conversation_id, channel, sender_username, sender_ig_id, text, received_at, status, status_reason",
    )
    .gte("received_at", retentionCutoff())
    .order("received_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(`Loading recent events: ${error.message}`);
  if (events.length === 0) return [];

  const { data: drafts, error: draftsError } = await supabase
    .from("drafts")
    .select("id, event_id, needs_human, status, created_at")
    .in(
      "event_id",
      events.map((e) => e.id),
    );
  if (draftsError) {
    throw new Error(`Loading drafts: ${draftsError.message}`);
  }

  const draftByEvent = new Map(drafts.map((d) => [d.event_id, d]));
  return events.map((event) => ({
    ...event,
    draft: draftByEvent.get(event.id) ?? null,
  }));
}

export type RecentEvent = Awaited<ReturnType<typeof getRecentEvents>>[number];

export async function getSetupProgress() {
  const user = await getCurrentUser();
  const supabase = await createClient();
  const knowledge = () =>
    supabase
      .from("knowledge_base")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id);

  const [brand, facts, sent] = await Promise.all([
    knowledge().eq("kind", "brand_profile"),
    knowledge().neq("kind", "brand_profile"),
    supabase
      .from("drafts")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id)
      .eq("status", "sent"),
  ]);
  for (const { error } of [brand, facts, sent]) {
    if (error) throw new Error(`Loading setup progress: ${error.message}`);
  }
  return {
    brand: (brand.count ?? 0) > 0,
    facts: (facts.count ?? 0) > 0,
    firstReply: (sent.count ?? 0) > 0,
  };
}

const WAIT_FOR_DRAFT_MS = 2 * 60 * 1000;

export function summarizeWaiting(events: RecentEvent[]) {
  const now = Date.now();
  const age = (e: RecentEvent) => now - new Date(e.received_at).getTime();
  return {
    recentlyWaiting: events.some(
      (e) =>
        (e.status === "received" || e.status === "processing") &&
        age(e) < WAIT_FOR_DRAFT_MS,
    ),
    stuck: events.some(
      (e) => e.status === "received" && age(e) >= WAIT_FOR_DRAFT_MS,
    ),
  };
}
