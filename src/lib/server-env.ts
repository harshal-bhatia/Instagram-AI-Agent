import "server-only";

import {
  parseServerEnv,
  shouldSkipEnvValidation,
  type ServerEnv,
} from "./env-schema";

export const serverEnv: ServerEnv = shouldSkipEnvValidation()
  ? (process.env as unknown as ServerEnv)
  : parseServerEnv(process.env);

export function getInstagramOAuthConfig() {
  const { INSTAGRAM_APP_ID, INSTAGRAM_APP_SECRET } = serverEnv;
  if (!INSTAGRAM_APP_ID || !INSTAGRAM_APP_SECRET) return null;
  return { appId: INSTAGRAM_APP_ID, appSecret: INSTAGRAM_APP_SECRET };
}

export function getMetaSigningSecrets(): string[] {
  return [serverEnv.INSTAGRAM_APP_SECRET, serverEnv.META_APP_SECRET].filter(
    (secret): secret is string => Boolean(secret),
  );
}
