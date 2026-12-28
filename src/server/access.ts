import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/db/types";

import { isMissingTable } from "./stopped-senders";

type Db = SupabaseClient<Database>;

// no row yet means the account is waiting for the admin
export type Access = "waiting" | "approved" | "stopped";

export const NOT_APPROVED_REASON: Record<
  Exclude<Access, "approved">,
  string
> = {
  waiting: "Your account is waiting for approval.",
  stopped: "Replies are paused for this account.",
};

export async function getAccess(db: Db, userId: string): Promise<Access> {
  const { data, error } = await db
    .from("account_access")
    .select("status")
    .eq("user_id", userId)
    .maybeSingle();
  // before the migration everyone keeps working
  if (error && isMissingTable(error)) return "approved";
  if (error) throw new Error(`Checking access: ${error.message}`);
  return data?.status ?? "waiting";
}

export async function approvedUserIds(
  db: Db,
  userIds: string[],
): Promise<Set<string>> {
  if (userIds.length === 0) return new Set();
  const { data, error } = await db
    .from("account_access")
    .select("user_id")
    .in("user_id", userIds)
    .eq("status", "approved");
  if (error && isMissingTable(error)) return new Set(userIds);
  if (error) throw new Error(`Checking access: ${error.message}`);
  return new Set(data.map((row) => row.user_id));
}

export async function setAccess(
  db: Db,
  input: { userId: string; status: "approved" | "stopped"; adminId: string },
) {
  const { error } = await db.from("account_access").upsert(
    {
      user_id: input.userId,
      status: input.status,
      changed_by: input.adminId,
      changed_at: new Date().toISOString(),
    },
    { onConflict: "user_id" },
  );
  if (error) throw new Error(`Saving access: ${error.message}`);
}

export async function listAccess(db: Db, userIds: string[]) {
  const access = new Map<string, Access>(userIds.map((id) => [id, "waiting"]));
  if (userIds.length === 0) return access;
  const { data, error } = await db
    .from("account_access")
    .select("user_id, status")
    .in("user_id", userIds);
  if (error && isMissingTable(error)) {
    return new Map<string, Access>(userIds.map((id) => [id, "approved"]));
  }
  if (error) throw new Error(`Loading access: ${error.message}`);
  for (const row of data) access.set(row.user_id, row.status);
  return access;
}
