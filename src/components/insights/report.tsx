import { ChartColumn } from "lucide-react";

import { EmptyState, StatTiles } from "@/components/layout/page";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { intentsLabel } from "@/lib/intents";
import { formatDuration } from "@/lib/time";
import {
  bucketDays,
  busiestHours,
  comparison,
  percent,
  repliesSent,
  type Bucket,
  type Insights,
  type Period,
} from "@/server/insights/report";

import { BarList } from "./bar-list";
import { ColumnChart } from "./column-chart";

const number = (n: number) => n.toLocaleString("en-IN");

const formatDay = (day: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" }).format(
    new Date(`${day}T00:00:00Z`),
  );
const shortDay = (day: string) =>
  formatDay(day, { day: "numeric", month: "short" });

const bucketTitle = ({ from, to }: Bucket) =>
  from === to
    ? formatDay(from, { weekday: "long", day: "numeric", month: "long" })
    : `${shortDay(from)} to ${shortDay(to)}`;

const hourLabel = (hour: number) =>
  `${hour % 12 || 12} ${hour < 12 ? "am" : "pm"}`;

export function InsightsReport({
  insights,
  days,
  suggestion,
}: {
  insights: Insights;
  days: Period;
  suggestion?: React.ReactNode;
}) {
  if (insights.messages === 0) {
    return (
      <EmptyState
        icon={ChartColumn}
        title={`No messages in the last ${days} days`}
      >
        Charts appear here once customers start writing.
      </EmptyState>
    );
  }

  const { outcomes } = insights;
  const sent = repliesSent(insights);
  const quick = percent(insights.withinHour, sent);
  const busiest = busiestHours(insights.hours);
  const perWhat = days > 31 ? "Week" : "Day";

  return (
    <>
      <StatTiles
        tiles={[
          {
            label: "Messages",
            value: number(insights.messages),
            note: comparison(insights, days) ?? "DMs and comments",
          },
          {
            label: "Customers",
            value: number(insights.customers),
            note: "Different people who wrote",
          },
          {
            label: "Replies sent",
            value: number(sent),
            note: `${number(outcomes.automatic)} sent automatically`,
          },
          {
            label: "Typical reply time",
            value:
              insights.medianReplySeconds === null
                ? "–"
                : formatDuration(insights.medianReplySeconds * 1000),
            note:
              quick === null ? "No replies yet" : `${quick}% within an hour`,
          },
        ]}
      />

      <Card>
        <CardHeader>
          <CardTitle>Messages per {perWhat.toLowerCase()}</CardTitle>
        </CardHeader>
        <CardContent>
          <ColumnChart
            label={`Messages per ${perWhat.toLowerCase()}`}
            firstHeading={perWhat}
            series={[
              { name: "DMs", color: "var(--chart-1)" },
              { name: "Comments", color: "var(--chart-2)" },
            ]}
            columns={bucketDays(insights.days).map((bucket) => ({
              label: shortDay(bucket.from),
              title: bucketTitle(bucket),
              values: [bucket.dms, bucket.comments],
            }))}
          />
        </CardContent>
      </Card>

      {suggestion}

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>What customers ask about</CardTitle>
          </CardHeader>
          <CardContent>
            {insights.intents.length > 0 ? (
              <BarList
                items={insights.intents.map((i) => ({
                  label: intentsLabel(i.intent),
                  value: i.total,
                }))}
              />
            ) : (
              <p className="text-sm text-muted-foreground">
                This fills in as replies are written.
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>What happened to each message</CardTitle>
          </CardHeader>
          <CardContent>
            <BarList
              items={[
                { label: "Sent as the AI wrote it", value: outcomes.asWritten },
                { label: "Sent after a change", value: outcomes.edited },
                { label: "Sent automatically", value: outcomes.automatic },
                { label: "Still waiting", value: outcomes.waiting },
                { label: "Reply rejected", value: outcomes.rejected },
                { label: "Too late to reply", value: outcomes.expired },
                { label: "Something went wrong", value: outcomes.failed },
                {
                  label: "No reply needed, such as spam",
                  value: outcomes.ignored,
                },
              ].filter((item) => item.value > 0)}
            />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>When customers write</CardTitle>
          <CardDescription>
            {busiest
              ? `Busiest from ${hourLabel(busiest.from)} to ${hourLabel(busiest.to)}, in your time zone.`
              : "By hour of the day, in your time zone."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ColumnChart
            label="Messages by hour of the day"
            firstHeading="Hour"
            series={[{ name: "Messages", color: "var(--chart-1)" }]}
            columns={insights.hours.map((value, hour) => ({
              label: hourLabel(hour),
              title: `${hourLabel(hour)} to ${hourLabel((hour + 1) % 24)}`,
              values: [value],
            }))}
          />
        </CardContent>
      </Card>
    </>
  );
}
