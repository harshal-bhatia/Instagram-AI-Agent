import type { Metadata } from "next";
import { Suspense } from "react";

import { Page, PageHeader, Skeleton } from "@/components/layout/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { Notice } from "@/components/ui/notice";
import { requireAdmin } from "@/lib/auth/dal";
import { createAdminClient } from "@/lib/supabase/admin";
import { findTestAccount } from "@/server/instagram/store";

import { disconnectInstagram } from "../../actions";
import { createTestInstagramAccount } from "./actions";
import { SimulatorForm } from "./simulator-form";

export const metadata: Metadata = { title: "Test tools" };

export default function TestingPage() {
  return (
    <Page>
      <Suspense fallback={<Skeleton className="h-96" />}>
        <Testing />
      </Suspense>
    </Page>
  );
}

async function Testing() {
  const user = await requireAdmin();
  const account = await findTestAccount(createAdminClient(), user.id);

  return (
    <>
      <PageHeader
        title="Test tools"
        description="Try the whole flow without Instagram: send yourself a message and watch the reply being written."
      />
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            Test Instagram account
            {account && <Badge variant="success">Ready</Badge>}
          </CardTitle>
          <CardDescription>
            A made-up account that belongs only to you. Replies to it are marked
            as sent, but nothing goes to Instagram. It can stay next to a real
            account.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {account ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="font-medium">@{account.username}</span>
              <ConfirmButton
                action={disconnectInstagram}
                fields={{ accountId: account.id }}
                title="Remove the test account?"
                description="Its past conversations stay. You can create a new test account at any time."
                confirmLabel="Remove"
                variant="outline"
                size="sm"
              >
                Remove
              </ConfirmButton>
            </div>
          ) : (
            <form action={createTestInstagramAccount}>
              <Button type="submit">Create the test account</Button>
            </form>
          )}
        </CardContent>
      </Card>

      {account && (
        <Card>
          <CardHeader>
            <CardTitle>Send a test message</CardTitle>
            <CardDescription>
              Posts a signed webhook to this app&apos;s own address, just as
              Instagram does. The reply is written from your own knowledge base.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <SimulatorForm />
            <Notice tone="info">
              Each test uses one real AI request, and follows your own automatic
              reply and email settings.
            </Notice>
          </CardContent>
        </Card>
      )}
    </>
  );
}
