import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database, DecisionSource, DraftStatus } from "@/db/types";

import { replyTooLong } from "./rules";
import { decideDraft } from "./store";

type Db = SupabaseClient<Database>;

export type DecisionRequest = {
  draftId: string;
  userId: string;
  actorId: string | null;
  via: DecisionSource;
  decision:
    | {
        kind: "approve";
        text?: string;
        replyType?: "comment_reply" | "private_reply";
      }
    | { kind: "reject" };
};

export type DecisionOutcome =
  | {
      ok: true;
      status: Extract<DraftStatus, "approved" | "edited" | "rejected">;
      queued: boolean;
    }
  | {
      ok: false;
      reason: "not_found" | "already_handled" | "empty" | "too_long";
      message: string;
    };

export type DecisionDeps = {
  db: Db;
  queueSend: (draftId: string) => Promise<boolean>;
};

export const TOO_LONG_MESSAGE =
  "The reply is too long for Instagram. Shorten it a little and try again.";

const ALREADY_HANDLED: Record<DraftStatus, string> = {
  pending: "This reply is still waiting.",
  approved: "This reply was already approved.",
  edited: "This reply was already approved.",
  sending: "This reply is already being sent.",
  sent: "This reply was already sent.",
  rejected: "This reply was already rejected.",
  failed: "Sending this reply failed. Try again from the dashboard.",
  expired: "Instagram no longer accepts a reply to this message.",
};

export async function makeDecision(
  deps: DecisionDeps,
  request: DecisionRequest,
): Promise<DecisionOutcome> {
  const { data: draft, error } = await deps.db
    .from("drafts")
    .select("id, text, reply_type, status")
    .eq("id", request.draftId)
    .eq("user_id", request.userId)
    .maybeSingle();
  if (error) throw new Error(`Loading the draft: ${error.message}`);
  if (!draft) {
    return {
      ok: false,
      reason: "not_found",
      message: "This reply no longer exists.",
    };
  }
  if (draft.status !== "pending") {
    return {
      ok: false,
      reason: "already_handled",
      message: ALREADY_HANDLED[draft.status],
    };
  }

  const base = {
    draftId: request.draftId,
    userId: request.userId,
    actorId: request.actorId,
    via: request.via,
  };
  const handledElsewhere = async (): Promise<DecisionOutcome> => {
    // Someone decided first, a moment ago: report what they chose.
    const { data } = await deps.db
      .from("drafts")
      .select("status")
      .eq("id", request.draftId)
      .maybeSingle();
    return {
      ok: false,
      reason: "already_handled",
      message: data
        ? ALREADY_HANDLED[data.status]
        : "This reply was already handled.",
    };
  };

  if (request.decision.kind === "reject") {
    const ok = await decideDraft(deps.db, {
      ...base,
      decision: { kind: "reject" },
    });
    if (!ok) return handledElsewhere();
    return { ok: true, status: "rejected", queued: false };
  }

  const text = (request.decision.text ?? draft.text).trim();
  if (!text)
    return { ok: false, reason: "empty", message: "The reply is empty." };
  if (replyTooLong(text)) {
    return { ok: false, reason: "too_long", message: TOO_LONG_MESSAGE };
  }
  const editedText = text === draft.text.trim() ? null : text;
  const isComment = draft.reply_type !== "dm";

  const ok = await decideDraft(deps.db, {
    ...base,
    decision: {
      kind: "approve",
      editedText,
      ...(isComment &&
        request.decision.replyType && {
          replyType: request.decision.replyType,
        }),
    },
  });
  if (!ok) return handledElsewhere();

  const status = editedText ? "edited" : "approved";
  const queued = await deps.queueSend(request.draftId);
  return { ok: true, status, queued };
}
