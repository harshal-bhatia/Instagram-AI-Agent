import { CircleCheck, CircleDashed } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";

import {
  EmptyState,
  Page,
  PageHeader,
  Skeleton,
  StatTiles,
} from "@/components/layout/page";
import { TimeAgo } from "@/components/live/time-ago";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { requireAdmin } from "@/lib/auth/dal";
import { env } from "@/lib/env";
import { serverEnv } from "@/lib/server-env";

import { getUserTimeZone } from "../../data";
import { getBacklog, getProblems } from "../data";

export const metadata: Metadata = { title: "System health" };

export default function SystemPage() {
  return (
    <Page>
      <Suspense fallback={<Skeleton className="h-96" />}>
        <System />
      </Suspense>
    </Page>
  );
}

async function System() {
  await requireAdmin();
  const [backlog, problems, timeZone] = await Promise.all([
    getBacklog(),
    getProblems(),
    getUserTimeZone(),
  ]);
  const number = (n: number) => n.toLocaleString("en-IN");

  return (
    <>
      <PageHeader
        title="System health"
        description="What's stuck, what failed and how the app is set up, across every client."
      />
      <StatTiles
        tiles={[
          {
            label: "Messages stuck",
            value: number(backlog.unwritten),
            note: "No reply written after 10 minutes",
          },
          {
            label: "Replies not sent",
            value: number(backlog.unsent),
            note: "Approved over 10 minutes ago",
          },
          {
            label: "Entries not indexed",
            value: number(backlog.unindexed),
            note: "Matched by words until then",
          },
          {
            label: "Problems this week",
            value: problems.length === 25 ? "25+" : number(problems.length),
            note: "Listed below",
          },
        ]}
      />
      <p className="-mt-3 text-sm text-muted-foreground">
        Stuck messages and unsent replies are retried every hour (every 2
        minutes in development). If these numbers don&apos;t go down, check that
        the Inngest job runner is running.
      </p>

      <Card>
        <CardHeader>
          <CardTitle>Problems in the last 7 days</CardTitle>
          <CardDescription>
            The raw errors. Clients only see a short explanation in plain words.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {problems.length === 0 ? (
            <EmptyState icon={CircleCheck} title="No problems this week" />
          ) : (
            <ul className="divide-y">
              {problems.map((problem) => (
                <li
                  key={problem.id}
                  className="flex flex-col gap-1 py-3 text-sm first:pt-0 last:pb-0"
                >
                  <p className="flex flex-wrap items-baseline justify-between gap-x-4">
                    <span className="font-medium">{problem.what}</span>
                    <TimeAgo
                      iso={problem.at}
                      timeZone={timeZone}
                      className="text-xs text-muted-foreground"
                    />
                  </p>
                  <p className="text-muted-foreground">{problem.email}</p>
                  <p className="rounded-md bg-muted px-2.5 py-1.5 font-mono text-xs break-words">
                    {problem.error ?? "No error was saved."}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Setup</CardTitle>
          <CardDescription>
            Read from the server&apos;s environment variables. Keys are never
            shown, only whether they&apos;re set.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="divide-y">
            {services().map((service) => (
              <li
                key={service.name}
                className="flex items-start gap-3 py-3 text-sm first:pt-0 last:pb-0"
              >
                {service.ready ? (
                  <CircleCheck
                    className="mt-0.5 size-4 shrink-0 text-success"
                    aria-hidden
                  />
                ) : (
                  <CircleDashed
                    className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                    aria-hidden
                  />
                )}
                <div className="flex min-w-0 flex-col gap-0.5">
                  <p className="font-medium">
                    {service.name}{" "}
                    <span className="font-normal text-muted-foreground">
                      {service.ready ? "Ready" : "Not set up"}
                    </span>
                  </p>
                  <p className="break-words text-muted-foreground">
                    {service.ready ? service.detail : service.missing}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </>
  );
}

function services() {
  const e = serverEnv;
  return [
    {
      name: "AI replies (Gemini)",
      ready: Boolean(e.GOOGLE_GENERATIVE_AI_API_KEY),
      detail: `${e.GEMINI_MODEL}, thinking ${e.GEMINI_THINKING_LEVEL}, up to ${e.GEMINI_REQUESTS_PER_MINUTE} a minute`,
      missing:
        "Set GOOGLE_GENERATIVE_AI_API_KEY. Until then no replies are written.",
    },
    {
      name: "Smart search",
      ready: Boolean(e.GOOGLE_GENERATIVE_AI_API_KEY),
      detail: `${e.GEMINI_EMBEDDING_MODEL}, from ${e.SMART_SEARCH_FROM_TOKENS.toLocaleString("en-IN")} tokens`,
      missing: "Uses the same Gemini key. Until then it matches by words only.",
    },
    {
      name: "Email (Resend)",
      ready: Boolean(e.RESEND_API_KEY),
      detail: `Sent from ${e.EMAIL_FROM}`,
      missing: "Set RESEND_API_KEY to send approval emails.",
    },
    {
      name: "Connecting Instagram",
      ready: Boolean(e.INSTAGRAM_APP_ID && e.INSTAGRAM_APP_SECRET),
      detail: `Graph API ${e.INSTAGRAM_GRAPH_API_VERSION}`,
      missing:
        "Set INSTAGRAM_APP_ID and INSTAGRAM_APP_SECRET so clients can connect.",
    },
    {
      name: "Receiving Instagram messages",
      ready: Boolean(
        e.INSTAGRAM_WEBHOOK_VERIFY_TOKEN && e.INSTAGRAM_APP_SECRET,
      ),
      detail: `Webhook: ${env.NEXT_PUBLIC_APP_URL.replace(/\/+$/, "")}/api/webhooks/instagram`,
      missing:
        "Set INSTAGRAM_APP_SECRET and INSTAGRAM_WEBHOOK_VERIFY_TOKEN, then enter the same token in the Meta app.",
    },
  ];
}
