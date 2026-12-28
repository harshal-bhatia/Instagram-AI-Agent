import { ChartColumn } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { AdminDetail } from "@/components/admin/admin-only";
import { PeriodLinks } from "@/components/insights/period-links";
import { InsightsReport } from "@/components/insights/report";
import {
  EmptyState,
  Page,
  PageHeader,
  Skeleton,
} from "@/components/layout/page";
import { buttonVariants } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { getCurrentUser } from "@/lib/auth/dal";
import { intentsLabel } from "@/lib/intents";
import { createClient } from "@/lib/supabase/server";
import { AUTO_SENDABLE_INTENTS } from "@/server/approval/rules";
import {
  autoSendSuggestions,
  parsePeriod,
  percent,
  type Insights,
} from "@/server/insights/report";

import { getInsights } from "./data";

export const metadata: Metadata = { title: "Insights" };

export default function InsightsPage({
  searchParams,
}: PageProps<"/dashboard/insights">) {
  return (
    <Page>
      <PageHeader
        title="Insights"
        description="What customers write about, and how quickly they hear back."
      />
      <Suspense fallback={<Skeleton className="h-96" />}>
        <OwnInsights searchParams={searchParams} />
      </Suspense>
    </Page>
  );
}

async function OwnInsights({
  searchParams,
}: {
  searchParams: PageProps<"/dashboard/insights">["searchParams"];
}) {
  const days = parsePeriod((await searchParams).days);
  const insights = await getInsights(days);

  if (!insights) {
    return (
      <>
        <EmptyState icon={ChartColumn} title="Insights aren't ready yet">
          Your charts will appear here soon.
        </EmptyState>
        <AdminDetail>
          Run supabase/migrations/20261218090000_insights.sql in the Supabase
          SQL editor.
        </AdminDetail>
      </>
    );
  }

  return (
    <>
      <PeriodLinks
        current={days}
        href={(d) => `/dashboard/insights?days=${d}`}
      />
      <InsightsReport
        insights={insights}
        days={days}
        suggestion={<AutoSendTip intents={insights.intents} />}
      />
      {insights.messages > 0 && (
        <AdminDetail>
          {insights.averageConfidence !== null &&
            `Average confidence ${Math.round(insights.averageConfidence * 100)}% · `}
          {insights.flagged.toLocaleString("en-IN")} flagged for a person (
          {percent(insights.flagged, insights.messages)}%)
        </AdminDetail>
      )}
    </>
  );
}

async function AutoSendTip({ intents }: { intents: Insights["intents"] }) {
  const user = await getCurrentUser();
  const supabase = await createClient();
  const { data: settings } = await supabase
    .from("settings")
    .select("auto_send_intents, require_approval_dms")
    .eq("user_id", user.id)
    .maybeSingle();
  // Nothing to suggest when every DM already goes out on its own.
  if (!settings?.require_approval_dms) return null;

  const [best] = autoSendSuggestions(intents, {
    allowed: AUTO_SENDABLE_INTENTS,
    alreadyOn: settings.auto_send_intents,
  });
  if (!best) return null;
  const decided = best.asWritten + best.edited + best.rejected;
  return (
    <Notice
      tone="info"
      action={
        <Link
          href="/dashboard/settings"
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          Open settings
        </Link>
      }
    >
      <span className="font-medium">Save some time.</span> You sent{" "}
      {best.asWritten} of {decided} replies about{" "}
      {intentsLabel(best.intent).toLowerCase()} without changing a word. You can
      let these go out on their own.
    </Notice>
  );
}
