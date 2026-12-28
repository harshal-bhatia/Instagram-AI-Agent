"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { getCurrentUser } from "@/lib/auth/dal";
import { createAdminClient } from "@/lib/supabase/admin";
import { disconnectAccount } from "@/server/instagram/store";

export async function disconnectInstagram(formData: FormData) {
  const user = await getCurrentUser();
  const accountId = z.uuid().safeParse(formData.get("accountId"));
  if (!accountId.success) return;

  await disconnectAccount(createAdminClient(), user.id, accountId.data);
  refresh();
}
