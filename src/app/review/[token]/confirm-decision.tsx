"use client";

import { Check, X } from "lucide-react";
import Link from "next/link";
import { useActionState } from "react";

import { FormMessage } from "@/components/drafts/pending-draft-form";
import { Button, buttonVariants } from "@/components/ui/button";

import { decideFromReviewLink } from "./actions";

export function ConfirmDecision({
  decision,
  token,
  text,
  editHref,
}: {
  decision: "approve" | "reject";
  token: string;
  text: string;
  editHref: string;
}) {
  const [state, formAction, pending] = useActionState(decideFromReviewLink, {});
  const approve = decision === "approve";

  return (
    <form action={formAction} className="flex flex-col gap-3">
      <input type="hidden" name="token" value={token} />
      <input type="hidden" name="decision" value={decision} />
      <input type="hidden" name="text" value={text} />
      <p className="rounded-xl bg-muted px-4 py-3 text-sm whitespace-pre-wrap">
        {text}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="submit"
          variant={approve ? "default" : "destructive"}
          disabled={pending}
        >
          {approve ? <Check aria-hidden /> : <X aria-hidden />}
          {approve ? "Confirm and send" : "Confirm reject"}
        </Button>
        <Link href={editHref} className={buttonVariants({ variant: "ghost" })}>
          Edit instead
        </Link>
        <FormMessage state={state} />
      </div>
    </form>
  );
}
