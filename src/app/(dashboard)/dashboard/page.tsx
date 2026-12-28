import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { AdminDetail } from "@/components/admin/admin-only";
import {
  Page,
  PageHeader,
  Skeleton,
  StatTiles,
} from "@/components/layout/page";
import { buttonVariants } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { getCurrentUser } from "@/lib/auth/dal";
import { getInstagramOAuthConfig } from "@/lib/server-env";
import { formatDuration } from "@/lib/time";
import { repliesSent } from "@/server/insights/report";

import { getActiveInstagramAccount, getSetupProgress } from "./data";
import { countPendingDrafts } from "./inbox/data";
import { getInsights } from "./insights/data";
import { RecentEventsCard } from "./recent-events";
import { SetupGuide, setupSteps } from "./setup-guide";

export const metadata: Metadata = { title: "Home" };

export default function DashboardPage({
  searchParams,
}: PageProps<"/dashboard">) {
  return (
    <Page>
      <Suspense fallback={null}>
        <ConnectionNotice searchParams={searchParams} />
      </Suspense>
      <Suspense fallback={<HomeSkeleton />}>
        <Home />
      </Suspense>
    </Page>
  );
}

async function Home() {
  const [user, account, progress, waiting] = await Promise.all([
    getCurrentUser(),
    getActiveInstagramAccount(),
    getSetupProgress(),
    countPendingDrafts(),
  ]);
  const steps = setupSteps({
    ...progress,
    instagram: Boolean(account),
    canConnect: getInstagramOAuthConfig() !== null,
  });
  const ready = steps.every((step) => step.done);
  const firstName = user.fullName?.split(" ")[0];

  return (
    <>
      <PageHeader
        title={firstName ? `Hello, ${firstName}` : "Hello"}
        description={
          waiting > 0
            ? `${waiting === 1 ? "1 reply is" : `${waiting} replies are`} waiting for you to check.`
            : ready
              ? "You're all caught up."
              : "A few steps, and the AI can start writing your replies."
        }
        action={
          waiting > 0 && (
            <Link
              href="/dashboard/inbox"
              className={buttonVariants({ size: "lg" })}
            >
              Review replies
            </Link>
          )
        }
      />

      {account?.status === "token_expired" && (
        <Notice
          tone="warning"
          action={
            <a
              href="/api/instagram/connect"
              className={buttonVariants({ size: "sm" })}
            >
              Reconnect
            </a>
          }
        >
          Connect @{account.username} again to keep receiving messages and
          sending replies. Instagram asks for this from time to time.
        </Notice>
      )}

      {!ready && <SetupGuide steps={steps} />}
      {account && (
        <Suspense fallback={<Skeleton className="h-32" />}>
          <WeeklyStats />
        </Suspense>
      )}
      {account && (
        <Suspense fallback={<Skeleton className="h-64" />}>
          <RecentEventsCard />
        </Suspense>
      )}
    </>
  );
}

const NOTICES: Record<string, { text: string; error?: boolean }> = {
  connected: {
    text: "Instagram is connected. New DMs and comments will show up here.",
  },
  denied: {
    text: "Instagram wasn't connected, because access wasn't allowed. You can try again whenever you're ready.",
    error: true,
  },
  state_mismatch: {
    text: "Connecting to Instagram took too long. Please try again.",
    error: true,
  },
  in_use: {
    text: "That Instagram account is already connected to someone else's account here.",
    error: true,
  },
  not_configured: {
    text: "Connecting Instagram isn't available just yet. Please try again later.",
    error: true,
  },
  error: {
    text: "Something went wrong while connecting Instagram. Please try again.",
    error: true,
  },
};

async function ConnectionNotice({
  searchParams,
}: {
  searchParams: PageProps<"/dashboard">["searchParams"];
}) {
  const { instagram } = await searchParams;
  const notice =
    typeof instagram === "string" && Object.hasOwn(NOTICES, instagram)
      ? NOTICES[instagram]
      : undefined;
  if (!notice) return null;
  return (
    <div className="flex flex-col gap-2">
      <Notice tone={notice.error ? "error" : "success"}>{notice.text}</Notice>
      {notice.error && (
        <AdminDetail>
          {instagram === "not_configured"
            ? "INSTAGRAM_APP_ID and INSTAGRAM_APP_SECRET aren't set on the server."
            : `OAuth result: ${instagram}. The cause is in the server log.`}
        </AdminDetail>
      )}
    </div>
  );
}

async function WeeklyStats() {
  const [insights, waiting] = await Promise.all([
    getInsights(7),
    countPendingDrafts(),
  ]);
  if (!insights) {
    return (
      <AdminDetail>
        The weekly numbers need supabase/migrations/20261218090000_insights.sql.
        Run it in the Supabase SQL editor.
      </AdminDetail>
    );
  }
  const sent = repliesSent(insights);
  const number = (value: number) => value.toLocaleString("en-IN");

  return (
    <section aria-labelledby="weekly-stats" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-4">
        <h2 id="weekly-stats" className="font-semibold">
          Last 7 days
        </h2>
        <Link
          href="/dashboard/insights"
          className="text-sm text-primary underline-offset-4 hover:underline"
        >
          See insights
        </Link>
      </div>
      <StatTiles
        tiles={[
          {
            label: "Messages received",
            value: number(insights.messages),
            note: "DMs and comments",
          },
          {
            label: "Replies sent",
            value: number(sent),
            note:
              sent === 0
                ? "None yet"
                : `${number(insights.outcomes.automatic)} sent automatically`,
          },
          {
            label: "Waiting for you",
            value: number(waiting),
            note: waiting === 0 ? "All caught up" : "Open the Inbox",
            href: waiting > 0 ? "/dashboard/inbox" : undefined,
          },
          {
            label: "Typical reply time",
            value:
              insights.medianReplySeconds === null
                ? "–"
                : formatDuration(insights.medianReplySeconds * 1000),
            note: "From message to reply",
          },
        ]}
      />
    </section>
  );
}

function HomeSkeleton() {
  return (
    <>
      <Skeleton className="h-16" />
      <Skeleton className="h-64" />
    </>
  );
}
