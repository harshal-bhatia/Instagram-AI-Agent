import Link from "next/link";

import { cn } from "@/lib/utils";
import { PERIODS, type Period } from "@/server/insights/report";

export function PeriodLinks({
  current,
  href,
}: {
  current: Period;
  href: (days: Period) => string;
}) {
  return (
    <nav
      aria-label="Period"
      className="flex w-fit gap-1 rounded-lg border bg-card p-1"
    >
      {PERIODS.map((days) => (
        <Link
          key={days}
          href={href(days)}
          aria-current={days === current ? "page" : undefined}
          className={cn(
            "rounded-md px-3 py-1.5 text-sm transition-colors",
            days === current
              ? "bg-accent font-medium text-accent-foreground"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {days} days
        </Link>
      ))}
    </nav>
  );
}
