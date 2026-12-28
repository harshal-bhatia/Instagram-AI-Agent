import "server-only";

import { createTokenCipher } from "@/server/crypto/token-cipher";
import { createInstagramApi } from "@/server/instagram/api";

import { env } from "./env";
import { getInstagramOAuthConfig, serverEnv } from "./server-env";

export const INSTAGRAM_CALLBACK_PATH = "/api/instagram/callback";
export const OAUTH_STATE_COOKIE = "ig_oauth_state";

export function instagramRedirectUri() {
  return new URL(INSTAGRAM_CALLBACK_PATH, env.NEXT_PUBLIC_APP_URL).toString();
}

export function getInstagramApi() {
  const config = getInstagramOAuthConfig();
  if (!config) return null;
  return createInstagramApi({
    ...config,
    graphVersion: serverEnv.INSTAGRAM_GRAPH_API_VERSION,
  });
}

export function getTokenCipher() {
  return createTokenCipher(serverEnv.TOKEN_ENCRYPTION_KEY);
}
