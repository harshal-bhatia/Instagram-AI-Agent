"use client";

import { useLiveStatus } from "./live-updates";

const LABELS = {
  live: {
    text: "Live",
    dot: "bg-success",
    title: "New messages and drafts appear on their own.",
  },
  connecting: {
    text: "Connecting…",
    dot: "bg-muted-foreground/50",
    title: "Connecting to live updates.",
  },
  offline: {
    text: "Not live",
    dot: "bg-warning",
    title:
      "Live updates aren't connected, so pages check for changes every few seconds instead. Has the live updates migration been run?",
  },
} as const;

export function LiveIndicator() {
  const label = LABELS[useLiveStatus()];
  return (
    <span
      className="flex items-center gap-1.5 text-xs text-muted-foreground"
      title={label.title}
    >
      <span className={`size-2 rounded-full ${label.dot}`} aria-hidden />
      {label.text}
    </span>
  );
}
