import { timingSafeEqual } from "node:crypto";

import { NextResponse, type NextRequest } from "next/server";

import {
  getInstagramApi,
  getTokenCipher,
  INSTAGRAM_CALLBACK_PATH,
  instagramRedirectUri,
  OAUTH_STATE_COOKIE,
} from "@/lib/instagram";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { logAudit, saveConnectedAccount } from "@/server/instagram/store";

type Outcome =
  | "connected"
  | "denied"
  | "error"
  | "state_mismatch"
  | "in_use"
  | "not_configured";

function finish(request: NextRequest, outcome: Outcome) {
  const response = NextResponse.redirect(
    new URL(`/dashboard?instagram=${outcome}`, request.url),
  );
  response.cookies.set(OAUTH_STATE_COOKIE, "", {
    path: INSTAGRAM_CALLBACK_PATH,
    maxAge: 0,
  });
  return response;
}

function statesMatch(a: string | null | undefined, b: string | undefined) {
  if (!a || !b) return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;

  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  if (searchParams.get("error")) return finish(request, "denied");

  const expectedState = request.cookies.get(OAUTH_STATE_COOKIE)?.value;
  if (!statesMatch(searchParams.get("state"), expectedState)) {
    return finish(request, "state_mismatch");
  }

  const code = searchParams.get("code");
  if (!code) return finish(request, "error");

  const api = getInstagramApi();
  if (!api) return finish(request, "not_configured");

  const admin = createAdminClient();
  try {
    const shortLived = await api.exchangeCode(code, instagramRedirectUri());
    const longLived = await api.exchangeForLongLivedToken(
      shortLived.access_token,
    );
    const profile = await api.getProfile(longLived.access_token);

    const saved = await saveConnectedAccount(admin, {
      userId,
      profile,
      encryptedToken: getTokenCipher().encrypt(longLived.access_token),
      expiresInSeconds: longLived.expires_in,
    });
    if (!saved.ok) return finish(request, "in_use");

    try {
      await api.subscribeToWebhooks(longLived.access_token);
    } catch (error) {
      // The account is connected, but events won't arrive until this works.
      console.error("[instagram] webhook subscription failed", error);
      await logAudit(admin, {
        userId,
        actorId: null,
        action: "instagram.webhook_subscription_failed",
        entityType: "ig_account",
        entityId: saved.accountId,
        details: { message: String(error) },
      });
    }

    return finish(request, "connected");
  } catch (error) {
    console.error("[instagram] connecting the account failed", error);
    return finish(request, "error");
  }
}
