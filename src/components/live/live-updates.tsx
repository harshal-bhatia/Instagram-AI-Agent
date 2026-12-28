"use client";

import type { RealtimeChannel } from "@supabase/supabase-js";
import { useRouter } from "next/navigation";
import { createContext, use, useEffect, useState } from "react";

import {
  LIVE_EVENTS,
  userTopic,
  type DraftProgress,
  type InboxChange,
} from "@/lib/realtime";
import { createClient } from "@/lib/supabase/client";

export type LiveStatus = "connecting" | "live" | "offline";

type LiveState = {
  status: LiveStatus;
  replies: Record<string, string>;
};

const LiveContext = createContext<LiveState>({
  status: "offline",
  replies: {},
});

const REFRESH_DELAY_MS = 200;

function isDraftProgress(value: unknown): value is DraftProgress {
  const v = value as Partial<DraftProgress> | null;
  return typeof v?.eventId === "string" && typeof v.reply === "string";
}

function isInboxChange(value: unknown): value is InboxChange {
  const v = value as Partial<InboxChange> | null;
  return typeof v?.eventId === "string" && typeof v.table === "string";
}

export function LiveUpdatesProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [state, setState] = useState<LiveState>({
    status: "connecting",
    replies: {},
  });

  useEffect(() => {
    const supabase = createClient();
    let channel: RealtimeChannel | null = null;
    let cancelled = false;
    let connectedBefore = false;
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;

    const refreshSoon = () => {
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => router.refresh(), REFRESH_DELAY_MS);
    };
    const setStatus = (status: LiveStatus) =>
      setState((s) => (s.status === status ? s : { ...s, status }));

    async function connect() {
      const { data } = await supabase.auth.getSession();
      const userId = data.session?.user.id;
      if (cancelled) return;
      if (!userId) return setStatus("offline");

      await supabase.realtime.setAuth();
      if (cancelled) return;

      channel = supabase
        .channel(userTopic(userId), { config: { private: true } })
        .on("broadcast", { event: LIVE_EVENTS.draftProgress }, (message) => {
          const progress: unknown = message.payload;
          if (!isDraftProgress(progress)) return;
          setState((s) => ({
            ...s,
            replies: { ...s.replies, [progress.eventId]: progress.reply },
          }));
        })
        .on("broadcast", { event: LIVE_EVENTS.changed }, (message) => {
          const change: unknown = message.payload;
          if (!isInboxChange(change)) return;
          // A new drafting attempt starts from an empty reply.
          if (change.table === "events" && change.status === "processing") {
            setState((s) => {
              if (!(change.eventId in s.replies)) return s;
              const replies = { ...s.replies };
              delete replies[change.eventId];
              return { ...s, replies };
            });
          }
          refreshSoon();
        })
        .subscribe((status) => {
          if (status === "SUBSCRIBED") {
            setStatus("live");
            // After a reconnect, catch up on anything missed while offline.
            if (connectedBefore) refreshSoon();
            connectedBefore = true;
          } else if (
            status === "CHANNEL_ERROR" ||
            status === "TIMED_OUT" ||
            status === "CLOSED"
          ) {
            setStatus("offline");
          }
        });
    }

    connect().catch(() => setStatus("offline"));

    return () => {
      cancelled = true;
      clearTimeout(refreshTimer);
      if (channel) void supabase.removeChannel(channel);
    };
  }, [router]);

  return <LiveContext value={state}>{children}</LiveContext>;
}

export function useLiveStatus(): LiveStatus {
  return use(LiveContext).status;
}

export function useStreamingReply(eventId: string): string | undefined {
  return use(LiveContext).replies[eventId];
}
