import { Clock } from "lucide-react";

import { MESSAGE_RETENTION_DAYS } from "@/lib/retention";

export function RetentionNote() {
  return (
    <p className="flex items-start justify-center gap-2 text-center text-sm text-muted-foreground">
      <Clock className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>
        Messages are removed from this app after {MESSAGE_RETENTION_DAYS} days.{" "}
        <span className="font-medium text-foreground">
          Nothing is deleted from your Instagram.
        </span>
      </span>
    </p>
  );
}
