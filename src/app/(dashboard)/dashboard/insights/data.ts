import "server-only";

import { cache } from "react";

import { getCurrentUser, requireAdmin } from "@/lib/auth/dal";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import {
  parseInsights,
  type Insights,
  type Period,
} from "@/server/insights/report";

import { getUserTimeZone } from "../data";

type Result = Insights | null;

type Client = Awaited<ReturnType<typeof createClient>>;

async function load(
  db: Client,
  userId: string | null,
  days: Period,
): Promise<Result> {
  const { data, error } = await db.rpc("account_insights", {
    p_user_id: userId,
    p_days: days,
    p_timezone: await getUserTimeZone(),
  });
  // The function doesn't exist yet.
  if (error?.code === "PGRST202") return null;
  if (error) throw new Error(`Loading insights: ${error.message}`);
  return parseInsights(data);
}

export const getInsights = cache(async (days: Period): Promise<Result> => {
  const user = await getCurrentUser();
  return load(await createClient(), user.id, days);
});

export async function getClientInsights(
  userId: string | null,
  days: Period,
): Promise<Result> {
  await requireAdmin();
  return load(createAdminClient(), userId, days);
}
