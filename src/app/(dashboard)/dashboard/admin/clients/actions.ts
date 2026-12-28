"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import { requireAdmin } from "@/lib/auth/dal";
import { inngest, knowledgeChangedEvent } from "@/lib/inngest/client";
import { createAdminClient } from "@/lib/supabase/admin";
import { setAccess } from "@/server/access";

const clientId = z.uuid();

async function changeAccess(
  formData: FormData,
  status: "approved" | "stopped",
) {
  const admin = await requireAdmin();
  const id = clientId.safeParse(formData.get("clientId"));
  if (!id.success || id.data === admin.id) return;
  await setAccess(createAdminClient(), {
    userId: id.data,
    status,
    adminId: admin.id,
  });
  if (status === "approved") {
    // anything they added while waiting gets its vectors now
    await inngest.send(knowledgeChangedEvent(id.data)).catch((error) => {
      console.error("[admin] queueing indexing failed", error);
    });
  }
  refresh();
}

export async function approveClient(formData: FormData) {
  await changeAccess(formData, "approved");
}

export async function stopClient(formData: FormData) {
  await changeAccess(formData, "stopped");
}
