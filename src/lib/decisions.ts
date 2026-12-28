import "server-only";

import { inngest, sendRequest } from "@/lib/inngest/client";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  type DecisionOutcome,
  type DecisionRequest,
  makeDecision,
} from "@/server/approval/decide";

export async function queueSend(draftId: string, attempt?: string) {
  try {
    await inngest.send(sendRequest(draftId, attempt));
    return true;
  } catch (error) {
    console.error("[decisions] queueing the send failed", error);
    return false;
  }
}

export function decide(request: DecisionRequest): Promise<DecisionOutcome> {
  return makeDecision(
    {
      db: createAdminClient(),
      queueSend: (draftId) => queueSend(draftId),
    },
    request,
  );
}

export const QUEUE_DOWN =
  "Approved. Sending may take a little longer than usual.";
