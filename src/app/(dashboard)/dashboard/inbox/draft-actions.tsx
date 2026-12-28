"use client";

import { RotateCcw } from "lucide-react";
import { useActionState } from "react";

import {
  FormMessage,
  PendingDraftForm,
} from "@/components/drafts/pending-draft-form";
import { Button } from "@/components/ui/button";

import { decideOnDraft } from "./actions";

export function PendingDraftActions({
  draftId,
  text,
  isComment,
}: {
  draftId: string;
  text: string;
  isComment: boolean;
}) {
  return (
    <PendingDraftForm
      action={decideOnDraft}
      hidden={{ draftId }}
      text={text}
      isComment={isComment}
    />
  );
}

export function FailedSendActions({ draftId }: { draftId: string }) {
  const [state, formAction, pending] = useActionState(decideOnDraft, {});
  return (
    <form action={formAction} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="draftId" value={draftId} />
      <Button
        type="submit"
        name="decision"
        value="retry"
        variant="outline"
        size="sm"
        disabled={pending}
      >
        <RotateCcw aria-hidden />
        Try again
      </Button>
      <FormMessage state={state} />
    </form>
  );
}
