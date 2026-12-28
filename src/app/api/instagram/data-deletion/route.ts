import { randomBytes } from "node:crypto";

import type { NextRequest } from "next/server";

import { env } from "@/lib/env";
import { getMetaSigningSecrets } from "@/lib/server-env";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseSignedRequest } from "@/server/instagram/signature";
import { deleteInstagramUserData } from "@/server/instagram/store";

export async function POST(request: NextRequest) {
  const form = await request.formData().catch(() => null);
  const signedRequest = form?.get("signed_request");
  if (typeof signedRequest !== "string") {
    return new Response("Missing signed_request", { status: 400 });
  }

  const payload = parseSignedRequest(signedRequest, getMetaSigningSecrets());
  if (!payload?.user_id) {
    return new Response("Invalid signed_request", { status: 401 });
  }

  const confirmationCode = randomBytes(9).toString("hex");
  await deleteInstagramUserData(
    createAdminClient(),
    String(payload.user_id),
    confirmationCode,
  );

  const statusUrl = new URL("/data-deletion", env.NEXT_PUBLIC_APP_URL);
  statusUrl.searchParams.set("code", confirmationCode);
  return Response.json({
    url: statusUrl.toString(),
    confirmation_code: confirmationCode,
  });
}
