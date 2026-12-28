import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { z } from "zod";

import { PeriodLinks } from "@/components/insights/period-links";
import { InsightsReport } from "@/components/insights/report";
import {
  Page,
  PageHeader,
  Skeleton,
  StatTiles,
} from "@/components/layout/page";
import { Notice } from "@/components/ui/notice";
import { requireAdmin } from "@/lib/auth/dal";
import { parsePeriod, percent, type Insights } from "@/server/insights/report";

import { getClientInsights } from "../../insights/data";
import { getClientEmail } from "../data";

export const metadata: Metadata = { title: "Usage" };

const PATH = "/dashboard/admin/usage";

export default function UsagePage({
  searchParams,
}: PageProps<"/dashboard/admin/usage">) {
  return (
    <Page>
      <Suspense fallback={<Skeleton className="h-96" />}>
        <Usage searchParams={searchParams} />
      </Suspense>
    </Page>
  );
}

async function Usage({
  searchParams,
}: {
  searchParams: PageProps<"/dashboard/admin/usage">["searchParams"];
}) {
  await requireAdmin();
  const params = await searchParams;
  const days = parsePeriod(params.days);
  const asked = z.uuid().safeParse(params.client);
  const client = asked.success ? asked.data : null;
  const [insights, email] = await Promise.all([
    getClientInsights(client, days),
    client ? getClientEmail(client) : null,
  ]);

  return (
    <>
      <PageHeader
        title={client ? (email ?? "Deleted account") : "Usage"}
        description={
          client
            ? "This client's numbers. Their customers' messages aren't shown."
            : "Every client added together. Test accounts are left out."
        }
        action={
          client && (
            <Link
              href={`${PATH}?days=${days}`}
              className="text-sm text-primary underline-offset-4 hover:underline"
            >
              See all clients together
            </Link>
          )
        }
      />
      {insights ? (
        <>
          <PeriodLinks
            current={days}
            href={(d) =>
              `${PATH}?days=${d}${client ? `&client=${client}` : ""}`
            }
          />
          <InsightsReport insights={insights} days={days} />
          {insights.messages > 0 && <AiQuality insights={insights} />}
        </>
      ) : (
        <Notice tone="warning">
          Run supabase/migrations/20261218090000_insights.sql in the Supabase
          SQL editor to see these numbers.
        </Notice>
      )}
    </>
  );
}

function AiQuality({ insights }: { insights: Insights }) {
  const { outcomes } = insights;
  const unchanged = percent(
    outcomes.asWritten,
    outcomes.asWritten + outcomes.edited + outcomes.rejected,
  );
  return (
    <section aria-labelledby="ai-quality" className="flex flex-col gap-3">
      <h2 id="ai-quality" className="font-semibold">
        How well the AI did
      </h2>
      <StatTiles
        tiles={[
          {
            label: "Approved unchanged",
            value: unchanged === null ? "–" : `${unchanged}%`,
            note: "Of replies a person decided on",
          },
          {
            label: "Average confidence",
            value:
              insights.averageConfidence === null
                ? "–"
                : `${Math.round(insights.averageConfidence * 100)}%`,
            note: "How sure the AI said it was",
          },
          {
            label: "Flagged for a person",
            value: `${percent(insights.flagged, insights.messages)}%`,
            note: `${insights.flagged.toLocaleString("en-IN")} messages`,
          },
          {
            label: "Failed",
            value: outcomes.failed.toLocaleString("en-IN"),
            note: "See System health",
            href: "/dashboard/admin/system",
          },
        ]}
      />
    </section>
  );
}
