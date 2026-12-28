"use client";

import { Send } from "lucide-react";
import { useActionState } from "react";

import { FormMessage } from "@/components/drafts/pending-draft-form";
import { Button } from "@/components/ui/button";

import { sendTestNotification } from "./actions";

export function TestNotificationButton() {
  const [state, formAction, pending] = useActionState(sendTestNotification, {});
  return (
    <form action={formAction} className="flex flex-wrap items-center gap-3">
      <Button type="submit" variant="outline" size="sm" disabled={pending}>
        <Send aria-hidden />
        {pending ? "Sending…" : "Send a test email"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}
