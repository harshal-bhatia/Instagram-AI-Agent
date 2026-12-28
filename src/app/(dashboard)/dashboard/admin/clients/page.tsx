import { Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import {
  EmptyState,
  Initial,
  Page,
  PageHeader,
  Skeleton,
  StatTiles,
} from "@/components/layout/page";
import { TimeAgo } from "@/components/live/time-ago";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { requireAdmin } from "@/lib/auth/dal";
import { serverEnv } from "@/lib/server-env";
import { estimateTokens } from "@/server/knowledge/limits";
import { fitsWhole } from "@/server/knowledge/retrieval";

import { getUserTimeZone } from "../../data";
import { getClients, type Client } from "../data";
import { AccessButton } from "./access-button";
import { approveClient, stopClient } from "./actions";

export const metadata: Metadata = { title: "Clients" };

const PATH = "/dashboard/admin/clients";
const number = (n: number) => n.toLocaleString("en-IN");

export default function ClientsPage({ searchParams }: PageProps<typeof PATH>) {
  return (
    <Page wide>
      <Suspense fallback={<Skeleton className="h-96" />}>
        <Clients searchParams={searchParams} />
      </Suspense>
    </Page>
  );
}

async function Clients({
  searchParams,
}: {
  searchParams: PageProps<typeof PATH>["searchParams"];
}) {
  const admin = await requireAdmin();
  const asked = Number((await searchParams).page);
  const page = Number.isInteger(asked) && asked > 0 ? asked : 1;
  const [{ clients, total, pages }, timeZone] = await Promise.all([
    getClients(page),
    getUserTimeZone(),
  ]);
  const sum = (pick: (client: Client) => number) =>
    clients.reduce((all, client) => all + pick(client), 0);
  // With several pages of clients, the sums cover the page you're on.
  const note = pages > 1 ? "on this page" : undefined;

  return (
    <>
      <PageHeader
        title="Clients"
        description="Everyone with an account, newest first, and how much each has added and used."
      />
      <StatTiles
        tiles={[
          { label: "Accounts", value: number(total) },
          {
            label: "Waiting for approval",
            value: number(clients.filter((c) => c.access === "waiting").length),
            note,
          },
          {
            label: "Knowledge tokens",
            value: number(estimateTokens(sum((c) => c.knowledge.chars))),
            note,
          },
          {
            label: "Messages in 30 days",
            value: number(sum((c) => c.messages)),
            note,
          },
          {
            label: "Replies waiting",
            value: number(sum((c) => c.waiting)),
            note,
          },
        ]}
      />
      {clients.length === 0 ? (
        <EmptyState icon={Users} title="No accounts on this page" />
      ) : (
        <Card className="gap-0 overflow-hidden py-0">
          <ul className="divide-y">
            {clients.map((client) => (
              <ClientRow
                key={client.id}
                client={client}
                isYou={client.id === admin.id}
                timeZone={timeZone}
              />
            ))}
          </ul>
        </Card>
      )}
      {pages > 1 && (
        <nav
          aria-label="Pages"
          className="flex items-center justify-between text-sm text-muted-foreground"
        >
          {page > 1 ? <PageLink page={page - 1}>Newer</PageLink> : <span />}
          Page {number(page)} of {number(pages)}
          {page < pages ? <PageLink page={page + 1}>Older</PageLink> : <span />}
        </nav>
      )}
    </>
  );
}

function PageLink({
  page,
  children,
}: {
  page: number;
  children: React.ReactNode;
}) {
  return (
    <Button
      variant="outline"
      size="sm"
      nativeButton={false}
      render={<Link href={`${PATH}?page=${page}`} />}
    >
      {children}
    </Button>
  );
}

function ClientRow({
  client,
  isYou,
  timeZone,
}: {
  client: Client;
  isYou: boolean;
  timeZone: string;
}) {
  return (
    <li className="grid gap-x-8 gap-y-4 p-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)_auto_auto] md:items-center md:p-5">
      <div className="flex min-w-0 items-start gap-3">
        <Initial name={client.name ?? client.email} />
        <div className="flex min-w-0 flex-col gap-1 text-sm">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium">
            <Link
              href={`/dashboard/admin/usage?client=${client.id}`}
              className="truncate underline-offset-4 hover:underline"
            >
              {client.name ?? client.email}
            </Link>
            {isYou && <Badge variant="accent">You</Badge>}
            {!isYou && client.access === "waiting" && (
              <Badge variant="warning">Waiting for approval</Badge>
            )}
            {!isYou && client.access === "stopped" && (
              <Badge variant="destructive">Access stopped</Badge>
            )}
          </p>
          {client.name && (
            <p className="truncate text-muted-foreground">{client.email}</p>
          )}
          <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <InstagramStatus instagram={client.instagram} />
          </p>
        </div>
      </div>

      <KnowledgeSize knowledge={client.knowledge} />

      <dl className="grid grid-cols-3 gap-6 text-sm md:w-72">
        <Fact label="Messages">{number(client.messages)}</Fact>
        <Fact label="Waiting">{number(client.waiting)}</Fact>
        <Fact label="Last sign-in">
          {client.lastSeenAt ? (
            <TimeAgo iso={client.lastSeenAt} timeZone={timeZone} />
          ) : (
            "Never"
          )}
        </Fact>
      </dl>

      <div className="md:w-32 md:text-right">
        {!isYou && <AccessControl client={client} />}
      </div>
    </li>
  );
}

function AccessControl({ client }: { client: Client }) {
  const name = client.name ?? client.email;
  if (client.access === "approved") {
    return (
      <ConfirmButton
        action={stopClient}
        fields={{ clientId: client.id }}
        title={`Stop access for ${name}?`}
        description="Their messages are still saved, but no AI replies are written and nothing is sent until you allow them again."
        confirmLabel="Stop access"
        variant="outline"
        size="sm"
      >
        Stop access
      </ConfirmButton>
    );
  }
  return (
    <form action={approveClient}>
      <input type="hidden" name="clientId" value={client.id} />
      <AccessButton
        label={client.access === "waiting" ? "Approve" : "Allow again"}
      />
    </form>
  );
}

function Fact({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="tabular-nums">{children}</dd>
    </div>
  );
}

function InstagramStatus({ instagram }: { instagram: Client["instagram"] }) {
  if (!instagram) return "Instagram not connected";
  return (
    <>
      @{instagram.username}
      {instagram.is_test ? (
        <Badge variant="secondary">Test account</Badge>
      ) : instagram.status === "active" ? (
        <Badge variant="success">Connected</Badge>
      ) : (
        <Badge variant="warning">Needs reconnecting</Badge>
      )}
    </>
  );
}

const KINDS = [
  ["product", "product", "products"],
  ["faq", "answer", "answers"],
  ["policy", "policy", "policies"],
] as const;

function KnowledgeSize({ knowledge }: { knowledge: Client["knowledge"] }) {
  const limit = serverEnv.SMART_SEARCH_FROM_TOKENS;
  const tokens = estimateTokens(knowledge.chars);
  const percent =
    limit === 0 ? 100 : Math.min(100, Math.round((tokens / limit) * 100));
  const smart = !fitsWhole(knowledge, limit);
  const kinds = KINDS.flatMap(([kind, one, many]) => {
    const n = knowledge.counts[kind] ?? 0;
    return n > 0 ? [`${number(n)} ${n === 1 ? one : many}`] : [];
  });
  const unindexed = knowledge.searchable - knowledge.embedded;

  if (knowledge.items === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Nothing in the knowledge base
      </p>
    );
  }
  return (
    <div className="flex min-w-0 flex-col gap-1.5 text-sm">
      <p className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span>
          <span className="font-semibold tabular-nums">{number(tokens)}</span>{" "}
          tokens
        </span>
        <span className="text-xs text-muted-foreground">
          {smart ? "Smart search" : `${percent}% of ${number(limit)}`}
        </span>
      </p>
      <div
        className="h-2 overflow-hidden rounded-full bg-muted"
        role="meter"
        aria-label="Knowledge size, up to the point where smart search starts"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
      >
        <div
          className="h-full rounded-full bg-primary"
          style={{ width: `${percent}%` }}
        />
      </div>
      <p className="text-xs text-muted-foreground">
        {kinds.join(", ") || "Brand profile only"}
        {unindexed > 0 && ` · ${number(unindexed)} not indexed yet`}
      </p>
    </div>
  );
}
