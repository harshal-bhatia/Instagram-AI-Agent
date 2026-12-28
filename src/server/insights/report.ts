import { z } from "zod";

const count = z.number().int().min(0);

const insightsSchema = z.object({
  messages: count,
  previousMessages: count,
  customers: count,
  days: z.array(z.object({ day: z.string(), dms: count, comments: count })),
  hours: z.array(count).length(24),
  outcomes: z
    .object({
      as_written: count.default(0),
      edited: count.default(0),
      automatic: count.default(0),
      waiting: count.default(0),
      rejected: count.default(0),
      expired: count.default(0),
      failed: count.default(0),
      ignored: count.default(0),
    })
    .transform(({ as_written, ...rest }) => ({
      asWritten: as_written,
      ...rest,
    })),
  intents: z.array(
    z.object({
      intent: z.string(),
      total: count,
      asWritten: count,
      edited: count,
      rejected: count,
    }),
  ),
  medianReplySeconds: z.number().nullable(),
  withinHour: count,
  flagged: count,
  averageConfidence: z.number().nullable(),
});

export type Insights = z.infer<typeof insightsSchema>;

export function parseInsights(json: unknown): Insights {
  return insightsSchema.parse(json);
}

export const PERIODS = [7, 30, 90] as const;
export type Period = (typeof PERIODS)[number];

export function parsePeriod(value: string | string[] | undefined): Period {
  return PERIODS.find((days) => String(days) === value) ?? 30;
}

export function repliesSent({ outcomes }: Insights): number {
  return outcomes.asWritten + outcomes.edited + outcomes.automatic;
}

export function percent(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part / whole) * 100) : null;
}

export function comparison(insights: Insights, days: number): string | null {
  const { messages, previousMessages } = insights;
  // Percentages of a handful of messages swing wildly and say little.
  if (previousMessages < 10) return null;
  const change = percent(messages - previousMessages, previousMessages)!;
  if (change === 0) return `Same as the ${days} days before`;
  return `${Math.abs(change)}% ${change > 0 ? "more" : "less"} than the ${days} days before`;
}

export type Bucket = {
  from: string;
  to: string;
  dms: number;
  comments: number;
};

export function bucketDays(days: Insights["days"]): Bucket[] {
  const size = days.length > 31 ? 7 : 1;
  const buckets: Bucket[] = [];
  for (let end = days.length; end > 0; end -= size) {
    const part = days.slice(Math.max(0, end - size), end);
    buckets.unshift({
      from: part[0]!.day,
      to: part.at(-1)!.day,
      dms: part.reduce((sum, d) => sum + d.dms, 0),
      comments: part.reduce((sum, d) => sum + d.comments, 0),
    });
  }
  return buckets;
}

const ENOUGH_DECISIONS = 10;
const MOSTLY_UNCHANGED = 0.9;

export function autoSendSuggestions(
  intents: Insights["intents"],
  options: { allowed: readonly string[]; alreadyOn: readonly string[] },
) {
  return intents.filter((i) => {
    const decided = i.asWritten + i.edited + i.rejected;
    return (
      options.allowed.includes(i.intent) &&
      !options.alreadyOn.includes(i.intent) &&
      decided >= ENOUGH_DECISIONS &&
      i.asWritten / decided >= MOSTLY_UNCHANGED
    );
  });
}

export function busiestHours(
  hours: number[],
): { from: number; to: number } | null {
  if (hours.reduce((a, b) => a + b, 0) < 20) return null;
  const sumFrom = (h: number) =>
    hours[h]! + hours[(h + 1) % 24]! + hours[(h + 2) % 24]!;
  let from = 0;
  for (let h = 1; h < 24; h++) if (sumFrom(h) > sumFrom(from)) from = h;
  return { from, to: (from + 3) % 24 };
}
