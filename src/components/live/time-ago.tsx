"use client";

import {
  formatDateTime,
  formatRelative,
  replyWindowLabel,
  replyWindowUrgent,
} from "@/lib/time";

import { useNow } from "./use-now";

export function TimeAgo({
  iso,
  timeZone,
  className,
}: {
  iso: string;
  timeZone: string;
  className?: string;
}) {
  const now = useNow();
  const exact = formatDateTime(iso, timeZone);
  const relative = now === null ? null : formatRelative(iso, now);
  return (
    <time
      dateTime={iso}
      title={exact}
      className={className}
      suppressHydrationWarning
    >
      {relative ?? exact}
    </time>
  );
}

export function ReplyCountdown({ deadline }: { deadline: string }) {
  const now = useNow();
  if (now === null) return null;
  const urgent = replyWindowUrgent(deadline, now);
  return (
    <span
      className={urgent ? "font-medium text-warning" : "text-muted-foreground"}
    >
      {replyWindowLabel(deadline, now)}
    </span>
  );
}
