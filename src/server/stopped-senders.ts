import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/db/types";

type Db = SupabaseClient<Database>;

export const STOPPED_REASON = "You stopped replying to this account.";

export function normalizeUsername(username: string | null | undefined) {
  const name = username?.trim().replace(/^@/, "").toLowerCase() ?? "";
  return /^[a-z0-9._]{1,30}$/.test(name) ? name : null;
}

export function isMissingTable(error: { code?: string }) {
  return error.code === "PGRST205" || error.code === "42P01";
}

export type Sender = {
  igAccountId: string;
  senderIgId: string;
  username: string | null;
};

export async function findStoppedSender(db: Db, sender: Sender) {
  const username = normalizeUsername(sender.username);
  const columns = "id, sender_ig_id, sender_username, created_at";
  const [byId, byName] = await Promise.all([
    db
      .from("stopped_senders")
      .select(columns)
      .eq("ig_account_id", sender.igAccountId)
      .eq("sender_ig_id", sender.senderIgId)
      .limit(1),
    username
      ? db
          .from("stopped_senders")
          .select(columns)
          .eq("ig_account_id", sender.igAccountId)
          .eq("sender_username", username)
          .limit(1)
      : Promise.resolve({ data: [], error: null }),
  ]);
  const error = byId.error ?? byName.error;
  if (error) {
    // Before the migration runs, nobody is stopped: drafting carries on.
    if (isMissingTable(error)) return null;
    throw new Error(`Checking stopped senders: ${error.message}`);
  }
  return byId.data?.[0] ?? byName.data?.[0] ?? null;
}
