"use client";

import { Send, X } from "lucide-react";
import { useActionState, useState } from "react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import type { FormState } from "@/lib/form-state";

const MAX_BYTES = 1000;
const WARN_BYTES = 800;
const encoder = new TextEncoder();

export function PendingDraftForm({
  action,
  hidden,
  text,
  isComment,
  autoFocus = false,
}: {
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  hidden: Record<string, string>;
  text: string;
  isComment: boolean;
  autoFocus?: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  const [value, setValue] = useState(text);
  const bytes = encoder.encode(value.trim()).length;
  const edited = value.trim() !== text.trim();
  const tooLong = bytes > MAX_BYTES;

  return (
    <form action={formAction} className="flex flex-col gap-3">
      {Object.entries(hidden).map(([name, fieldValue]) => (
        <input key={name} type="hidden" name={name} value={fieldValue} />
      ))}
      <Textarea
        name="text"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        rows={Math.min(8, Math.max(3, Math.ceil(value.length / 80)))}
        aria-label="Reply. You can change the text before sending."
        aria-invalid={tooLong || undefined}
        autoFocus={autoFocus}
      />
      {(edited || bytes > WARN_BYTES) && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {tooLong ? (
            <span className="text-destructive">
              Too long for Instagram. Shorten it a little to send it.
            </span>
          ) : bytes > WARN_BYTES ? (
            <span>Getting close to Instagram&apos;s length limit.</span>
          ) : null}
          {edited && (
            <button
              type="button"
              onClick={() => setValue(text)}
              className="underline underline-offset-2 hover:text-foreground"
            >
              Undo my changes
            </button>
          )}
        </div>
      )}

      {isComment && (
        <fieldset className="flex flex-col gap-2 text-sm">
          <legend className="sr-only">How to reply</legend>
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name="replyType"
              value="comment_reply"
              defaultChecked
            />
            Reply under the comment, where everyone can see it
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name="replyType" value="private_reply" />
            Send a private DM instead
          </label>
        </fieldset>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="submit"
          name="decision"
          value="approve"
          disabled={pending || bytes === 0 || tooLong}
        >
          <Send aria-hidden />
          {edited ? "Send my version" : "Approve and send"}
        </Button>
        <Button
          type="submit"
          name="decision"
          value="reject"
          variant="ghost"
          disabled={pending}
        >
          <X aria-hidden />
          Reject
        </Button>
        <FormMessage state={state} />
      </div>
    </form>
  );
}

export function FormMessage({
  state,
}: {
  state: { error?: string; message?: string };
}) {
  if (!state.error && !state.message) return null;
  return (
    <p
      role="status"
      className={
        state.error
          ? "text-sm text-destructive"
          : "text-sm text-muted-foreground"
      }
    >
      {state.error ?? state.message}
    </p>
  );
}
