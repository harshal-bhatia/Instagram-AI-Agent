import type { Metadata } from "next";
import { Suspense } from "react";

import { ActionForm } from "@/components/action-form";
import { AdminDetail } from "@/components/admin/admin-only";
import { Initial, Page, PageHeader, Skeleton } from "@/components/layout/page";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { InfoTip } from "@/components/ui/info-tip";
import { Input } from "@/components/ui/input";
import { getCurrentUser } from "@/lib/auth/dal";
import { customerName } from "@/lib/customer";
import { intentsLabel } from "@/lib/intents";
import { getEmailConfig } from "@/lib/notifications";
import { getInstagramOAuthConfig } from "@/lib/server-env";
import { createClient } from "@/lib/supabase/server";
import {
  DEFAULT_TIME_ZONE,
  formatDate,
  isValidTimeZone,
  listTimeZones,
} from "@/lib/time";
import {
  AUTO_SEND_MIN_CONFIDENCE,
  AUTO_SENDABLE_INTENTS,
} from "@/server/approval/rules";
import { isMissingTable } from "@/server/stopped-senders";

import { disconnectInstagram } from "../actions";
import { resumeReplyingTo } from "../conversations/actions";
import { getActiveInstagramAccount, getUserTimeZone } from "../data";
import {
  saveApprovalSettings,
  saveNotificationSettings,
  saveTimeZone,
} from "./actions";
import { ResumeButton } from "./resume-button";
import { TestNotificationButton } from "./test-notification";
import { TimeZoneField } from "./time-zone-field";

export const metadata: Metadata = { title: "Settings" };

const optionClass =
  "flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2.5 text-sm transition-colors hover:bg-muted/50 has-checked:border-primary/40 has-checked:bg-accent";

export default function SettingsPage() {
  return (
    <Page>
      <PageHeader
        title="Settings"
        description="Your Instagram account, what is sent without asking you, and how we reach you."
      />
      <Suspense fallback={<Skeleton className="h-32" />}>
        <InstagramSettings />
      </Suspense>
      <Suspense fallback={<Skeleton className="h-80" />}>
        <ApprovalSettings />
      </Suspense>
      <Suspense fallback={<Skeleton className="h-32" />}>
        <StoppedSenders />
      </Suspense>
      <Suspense fallback={<Skeleton className="h-48" />}>
        <NotificationSettings />
      </Suspense>
      <Suspense fallback={<Skeleton className="h-40" />}>
        <TimeZoneSettings />
      </Suspense>
    </Page>
  );
}

async function InstagramSettings() {
  const [account, timeZone] = await Promise.all([
    getActiveInstagramAccount(),
    getUserTimeZone(),
  ]);
  const canConnect = getInstagramOAuthConfig() !== null;
  const expired = account?.status === "token_expired";
  // A plain link: the route redirects to Instagram, so no prefetching.
  const connect = (label: string) =>
    canConnect && (
      <a href="/api/instagram/connect" className={buttonVariants()}>
        {label}
      </a>
    );

  return (
    <Card id="instagram">
      <CardHeader>
        <CardTitle>Instagram account</CardTitle>
        {!account && (
          <CardDescription>
            {canConnect
              ? "Connect a Business or Creator account, so we can see new DMs and comments."
              : "Connecting isn't available just yet. Please check back soon."}
          </CardDescription>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {account ? (
          <div className="flex flex-wrap items-center gap-3">
            <Initial name={account.username} />
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="flex flex-wrap items-center gap-2 font-medium">
                @{account.username}
                {account.is_test && (
                  <Badge variant="secondary">Test account</Badge>
                )}
                {expired ? (
                  <Badge variant="warning">Needs reconnecting</Badge>
                ) : (
                  <Badge variant="success">Connected</Badge>
                )}
              </span>
              <span className="text-muted-foreground">
                Since {formatDate(account.connected_at, timeZone)}
              </span>
            </div>
            {expired && connect("Reconnect")}
            {account.is_test && connect("Connect a real account")}
            <ConfirmButton
              action={disconnectInstagram}
              fields={{ accountId: account.id }}
              title={`Disconnect @${account.username}?`}
              description="New messages will stop arriving and no replies will be sent. Your past conversations are kept, and you can connect again at any time."
              confirmLabel="Disconnect"
              variant="outline"
            >
              Disconnect
            </ConfirmButton>
          </div>
        ) : (
          <div>{connect("Connect Instagram")}</div>
        )}
        <AdminDetail>
          {account &&
            `Access token expires ${formatDate(account.token_expires_at, timeZone)} and is renewed automatically. `}
          {!canConnect &&
            "Connecting is off: INSTAGRAM_APP_ID and INSTAGRAM_APP_SECRET aren't both set. "}
          Account ID: {account?.ig_user_id ?? "none"}.
        </AdminDetail>
      </CardContent>
    </Card>
  );
}

async function ApprovalSettings() {
  const user = await getCurrentUser();
  const supabase = await createClient();
  const { data: settings, error } = await supabase
    .from("settings")
    .select(
      "require_approval_dms, require_approval_comments, auto_send_intents",
    )
    .eq("user_id", user.id)
    .maybeSingle();
  if (error) throw new Error(`Loading settings: ${error.message}`);
  const chosen = new Set(settings?.auto_send_intents ?? []);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Automatic replies</CardTitle>
        <CardDescription>
          Every reply waits for your approval unless you allow it here.
          Complaints, refunds, collaboration requests and anything the AI
          isn&apos;t sure about always wait for you.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <ActionForm action={saveApprovalSettings} submitLabel="Save">
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-medium">
              Send replies to these without asking me
            </legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {AUTO_SENDABLE_INTENTS.map((intent) => (
                <label key={intent} className={optionClass}>
                  <input
                    type="checkbox"
                    name="autoSendIntents"
                    value={intent}
                    defaultChecked={chosen.has(intent)}
                  />
                  {intentsLabel(intent)}
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset className="flex flex-col gap-2 border-t pt-4">
            <legend className="sr-only">Send everything</legend>
            <p className="text-sm font-medium">
              Or send every reply without asking me
            </p>
            <label className={optionClass}>
              <input
                type="checkbox"
                name="autoSendAllDms"
                defaultChecked={
                  settings ? !settings.require_approval_dms : false
                }
              />
              All replies to DMs
            </label>
            <label className={optionClass}>
              <input
                type="checkbox"
                name="autoSendAllComments"
                defaultChecked={
                  settings ? !settings.require_approval_comments : false
                }
              />
              All replies to comments (everyone can see these)
            </label>
          </fieldset>
        </ActionForm>
        <AdminDetail>
          &quot;Not sure&quot; means under{" "}
          {Math.round(AUTO_SEND_MIN_CONFIDENCE * 100)}% confidence, or flagged
          by the AI or a safety check.
        </AdminDetail>
      </CardContent>
    </Card>
  );
}

async function StoppedSenders() {
  const user = await getCurrentUser();
  const supabase = await createClient();
  const [{ data: senders, error }, timeZone] = await Promise.all([
    supabase
      .from("stopped_senders")
      .select("id, sender_ig_id, sender_username, created_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(200),
    getUserTimeZone(),
  ]);
  // Hidden until the stopped senders migration has been run.
  if (error && isMissingTable(error)) return null;
  if (error) throw new Error(`Loading stopped senders: ${error.message}`);

  return (
    <Card id="stopped">
      <CardHeader>
        <CardTitle>Accounts you don&apos;t reply to</CardTitle>
        <CardDescription>
          Their messages and comments still appear in Conversations, but no
          reply is written for them.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {senders.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            None yet. To stop replying to someone, open their conversation and
            choose <span className="font-medium text-foreground">⋯</span> next
            to their name.
          </p>
        ) : (
          <ul className="flex flex-col divide-y">
            {senders.map((sender) => {
              const name = customerName(
                sender.sender_username,
                sender.sender_ig_id,
              );
              return (
                <li
                  key={sender.id}
                  className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0"
                >
                  <Initial name={name} />
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-medium">{name}</span>
                    <span className="text-sm text-muted-foreground">
                      Since {formatDate(sender.created_at, timeZone)}
                    </span>
                  </div>
                  <form action={resumeReplyingTo}>
                    <input type="hidden" name="stoppedId" value={sender.id} />
                    <ResumeButton name={name} />
                  </form>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

async function TimeZoneSettings() {
  const user = await getCurrentUser();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("settings")
    .select("timezone")
    .eq("user_id", user.id)
    .maybeSingle();
  if (error) throw new Error(`Loading settings: ${error.message}`);
  const current =
    data?.timezone && isValidTimeZone(data.timezone)
      ? data.timezone
      : DEFAULT_TIME_ZONE;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Time zone</CardTitle>
        <CardDescription>
          Used for every time you see here, and for your quiet hours.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ActionForm action={saveTimeZone} submitLabel="Save">
          <TimeZoneField zones={zonesWith(current)} current={current} />
        </ActionForm>
      </CardContent>
    </Card>
  );
}

function zonesWith(current: string) {
  const zones = listTimeZones();
  return zones.includes(current) ? zones : [current, ...zones];
}

async function NotificationSettings() {
  const user = await getCurrentUser();
  const supabase = await createClient();
  const { data: settings, error } = await supabase
    .from("settings")
    .select("notify_email, quiet_hours_start, quiet_hours_end, timezone")
    .eq("user_id", user.id)
    .maybeSingle();
  if (error) throw new Error(`Loading settings: ${error.message}`);
  const ready = Boolean(getEmailConfig());
  const on = settings?.notify_email ?? true;
  const quietStart = settings?.quiet_hours_start?.slice(0, 5);
  const quietEnd = settings?.quiet_hours_end?.slice(0, 5);
  const timeZone = settings?.timezone || DEFAULT_TIME_ZONE;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Notifications</CardTitle>
        <CardDescription>
          We email you when a reply waits for you. You can approve, edit or
          reject it straight from the email.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <ActionForm action={saveNotificationSettings} submitLabel="Save">
          <label className="flex items-start gap-2.5 text-sm">
            <input
              type="checkbox"
              name="notifyEmail"
              defaultChecked={on}
              disabled={!ready}
              className="mt-0.5"
            />
            {!ready && on && (
              <input type="hidden" name="notifyEmail" value="on" />
            )}
            <span className="flex flex-col">
              <span className="font-medium">Email me</span>
              <span className="text-muted-foreground">
                {ready
                  ? `Sent to ${user.email}`
                  : "Email isn't available just now. Replies still wait in your Inbox."}
              </span>
            </span>
          </label>

          <div className="group/quiet flex flex-col gap-2 text-sm">
            <div className="flex items-center gap-1.5">
              <label className="flex items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  name="quietHours"
                  defaultChecked={Boolean(quietStart && quietEnd)}
                />
                Quiet hours
              </label>
              <InfoTip label="What are quiet hours?">
                <p>
                  A time each day, such as overnight, when we don&apos;t email
                  you. When it ends, you get one email with everything still
                  waiting.
                </p>
                <p>
                  Nothing else stops: the AI keeps writing replies, they show in
                  your inbox, and replies you allow to go out automatically are
                  still sent.
                </p>
                <p>
                  Instagram only accepts a DM reply within 24 hours, so keep
                  them short enough to answer in time.
                </p>
              </InfoTip>
            </div>
            <div className="hidden flex-wrap items-center gap-2 pl-6 group-has-[input[name=quietHours]:checked]/quiet:flex">
              <label className="flex items-center gap-2">
                From
                <Input
                  type="time"
                  name="quietStart"
                  defaultValue={quietStart ?? "22:00"}
                  className="w-auto"
                />
              </label>
              <label className="flex items-center gap-2">
                to
                <Input
                  type="time"
                  name="quietEnd"
                  defaultValue={quietEnd ?? "08:00"}
                  className="w-auto"
                />
              </label>
              <span className="text-muted-foreground">
                {timeZone.replaceAll("_", " ")} time (change it below)
              </span>
            </div>
          </div>
        </ActionForm>

        {ready ? (
          <div className="border-t pt-4">
            <TestNotificationButton />
          </div>
        ) : (
          <AdminDetail>
            Email is off: RESEND_API_KEY isn&apos;t set on the server.
          </AdminDetail>
        )}
      </CardContent>
    </Card>
  );
}
