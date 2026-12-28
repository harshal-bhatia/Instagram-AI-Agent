import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/db/types";

export const PROGRESS_INTERVAL_MS = 250;

export function createLatestValueSender<T>(
  send: (value: T) => Promise<void>,
  minIntervalMs: number,
) {
  let pending: { value: T } | null = null;
  let running: Promise<void> | null = null;
  let lastSentAt = -Infinity;

  async function pump() {
    while (pending) {
      const wait = lastSentAt + minIntervalMs - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      const { value } = pending;
      pending = null;
      lastSentAt = Date.now();
      await send(value);
    }
    running = null;
  }

  return {
    push(value: T) {
      pending = { value };
      running ??= pump();
    },
    async flush() {
      while (running) await running;
    },
  };
}

export function createDraftProgressSender(
  db: SupabaseClient<Database>,
  { userId, eventId }: { userId: string; eventId: string },
) {
  let broken = false;
  return createLatestValueSender<string>(async (reply) => {
    if (broken) return;
    const { error } = await db.rpc("broadcast_draft_progress", {
      user_id: userId,
      event_id: eventId,
      reply_text: reply,
    });
    if (error) {
      broken = true;
      console.warn(
        "[live] Couldn't stream the draft to the browser; it will appear when finished.",
        error.message,
      );
    }
  }, PROGRESS_INTERVAL_MS);
}
