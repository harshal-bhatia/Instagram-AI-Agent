import type { NextRequest } from "next/server";

import { getMetaSigningSecrets } from "@/lib/server-env";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseSignedRequest } from "@/server/instagram/signature";
import { deauthorizeInstagramUser } from "@/server/instagram/store";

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

  await deauthorizeInstagramUser(createAdminClient(), String(payload.user_id));
  return Response.json({ success: true });
}
