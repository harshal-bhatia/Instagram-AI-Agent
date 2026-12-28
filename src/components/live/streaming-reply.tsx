"use client";

import { Sparkles } from "lucide-react";

import { useLiveStatus, useStreamingReply } from "./live-updates";

export function StreamingReply({
  eventId,
  status,
}: {
  eventId: string;
  status: "received" | "processing";
}) {
  const reply = useStreamingReply(eventId);
  const live = useLiveStatus() === "live";

  if (reply) {
    return (
      <div
        className="flex flex-col gap-2 rounded-lg border border-dashed border-primary/30 bg-accent/40 p-3"
        aria-busy="true"
      >
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Sparkles className="size-3.5 animate-pulse" aria-hidden />
          <span className="font-medium text-foreground">Writing…</span>
          <span>You can check and send it once it&apos;s done.</span>
        </div>
        <p className="text-sm whitespace-pre-line">
          {reply}
          <span
            className="ml-0.5 inline-block h-4 w-1.5 translate-y-0.5 animate-pulse bg-foreground/60"
            aria-hidden
          />
        </p>
      </div>
    );
  }

  return (
    <p className="flex items-center gap-2 text-xs text-muted-foreground">
      <Sparkles className="size-3.5 animate-pulse" aria-hidden />
      {status === "processing"
        ? live
          ? "Writing a reply… it will appear here as it's written."
          : "Writing a reply…"
        : "Getting ready to write a reply…"}
    </p>
  );
}
