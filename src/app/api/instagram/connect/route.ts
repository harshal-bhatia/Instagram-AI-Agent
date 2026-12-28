import { randomBytes } from "node:crypto";

import { NextResponse, type NextRequest } from "next/server";

import {
  getInstagramApi,
  INSTAGRAM_CALLBACK_PATH,
  instagramRedirectUri,
  OAUTH_STATE_COOKIE,
} from "@/lib/instagram";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  const api = getInstagramApi();
  if (!api) {
    return NextResponse.redirect(
      new URL("/dashboard?instagram=not_configured", request.url),
    );
  }

  const state = randomBytes(24).toString("base64url");
  const response = NextResponse.redirect(
    api.authorizeUrl(instagramRedirectUri(), state),
  );
  response.cookies.set(OAUTH_STATE_COOKIE, state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: INSTAGRAM_CALLBACK_PATH,
    maxAge: 10 * 60,
  });
  return response;
}
