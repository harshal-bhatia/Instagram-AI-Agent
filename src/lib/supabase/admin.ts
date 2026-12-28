import "server-only";

import { createClient } from "@supabase/supabase-js";

import type { Database } from "@/db/types";
import { env } from "@/lib/env";
import { serverEnv } from "@/lib/server-env";

export function createAdminClient() {
  return createClient<Database>(
    env.NEXT_PUBLIC_SUPABASE_URL,
    serverEnv.SUPABASE_SECRET_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}
